const WORKER_BUILD_VERSION = new URL(self.location.href).searchParams.get("v") || "unversioned";
const VERSION = `snapshots-pwa-${WORKER_BUILD_VERSION}`;
const SHELL_CACHE = `${VERSION}-shell`;
const RUNTIME_CACHE = `${VERSION}-runtime`;
// A rolling outage buffer, independent of code generations. Never preload an
// album: only successful slideshow requests enter, at most 24 × 2 MiB.
const RECENT_PHOTO_CACHE = "snapshots-slideshow-recent-v1";
const RECENT_PHOTO_LIMIT = 24;
const RECENT_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
// Allow a remix grid's copies without building up a write backlog when storage is slow.
const MAX_PENDING_RECENT_PHOTOS = 6;
let recentPhotoWrites = Promise.resolve();
let pendingRecentPhotos = 0;

const fetchWithNetworkDeadline = async (request, milliseconds = 8000) => {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      fetch(request, { signal: controller.signal }),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("Network request timed out"));
        }, milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const storeRecentPhoto = async (request, response) => {
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/") || !response.body)
    return;
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      let timer;
      const { done, value } = await Promise.race([
        reader.read(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Photo cache read timed out")), 15000);
        }),
      ]).finally(() => clearTimeout(timer));
      if (done) break;
      size += value.byteLength;
      if (size > RECENT_PHOTO_MAX_BYTES) {
        void reader.cancel().catch(() => {});
        return;
      }
      chunks.push(value);
    }
  } catch {
    void reader.cancel().catch(() => {});
    return;
  }
  if (!size) return;
  const store = async () => {
    const cache = await caches.open(RECENT_PHOTO_CACHE);
    // Evict before writing so even transient occupancy stays within the cap.
    await cache.delete(request);
    const keys = await cache.keys();
    for (const key of keys.slice(0, Math.max(0, keys.length - RECENT_PHOTO_LIMIT + 1)))
      await cache.delete(key);
    await cache.put(request, new Response(new Blob(chunks), { headers: response.headers }));
  };
  recentPhotoWrites = recentPhotoWrites.then(store).catch(() => {});
  await recentPhotoWrites;
};

const recentSlideshowPhoto = async (event) => {
  try {
    const response = await fetchWithNetworkDeadline(event.request, 4000);
    if (response.ok) {
      if (pendingRecentPhotos < MAX_PENDING_RECENT_PHOTOS) {
        const copy = response.clone();
        pendingRecentPhotos += 1;
        event.waitUntil(
          storeRecentPhoto(event.request, copy)
            .catch(() => {})
            .finally(() => {
              pendingRecentPhotos -= 1;
            }),
        );
      }
      return response;
    }
    const cache = await caches.open(RECENT_PHOTO_CACHE);
    const cached = await cache.match(event.request);
    return cached ?? response;
  } catch (error) {
    const cache = await caches.open(RECENT_PHOTO_CACHE);
    const cached = await cache.match(event.request);
    if (cached) return cached;
    throw error;
  }
};

const SHELL_DOCUMENTS = ["/", "/slideshow", "/slideshow/shell", "/slideshow/diagnostics"];
const SHELL_STATIC_ASSETS = [
  "/manifest.webmanifest",
  "/pwa-icon.svg",
  "/pwa-icon-192.png",
  "/pwa-icon-512.png",
  "/apple-touch-icon.png",
  "/favicon.svg",
];
const PRECACHE_DATA_PATHS = ["/search.sqlite", "/search-embeddings.sqlite"];

const isSameOrigin = (url) => url.origin === self.location.origin;
const isGeneratedAsset = (url) => /\.(?:css|js|mjs|wasm|otf|ttf|woff|woff2)$/i.test(url.pathname);
const isOfflineDataPath = (url) => url.pathname.endsWith(".sqlite");
// MapLibre's worker and the module it shares with the main bundle. Vendored
// because MapLibre 6 locates its worker from `import.meta.url`, which a bundled
// build cannot resolve — see `bin/prepare-maplibre-vendor.cjs`.
const isVendoredWorker = (url) => url.pathname.startsWith("/vendor/");

const documentAssetUrls = (html) => {
  const urls = new Set();
  for (const match of html.matchAll(/\b(?:href|src)=["']([^"']+)["']/gi)) {
    const url = new URL(match[1], self.location.origin);
    if (isSameOrigin(url) && isGeneratedAsset(url)) {
      urls.add(url.href);
    }
  }
  return [...urls];
};

const fetchAndStore = async (cache, request) => {
  const response = await fetch(request);
  if (!response.ok) {
    throw new Error(`Failed to precache ${request}: ${response.status}`);
  }
  await cache.put(request, response.clone());
  return response;
};

const installOfflineShell = async () => {
  const [shellCache, runtimeCache] = await Promise.all([
    caches.open(SHELL_CACHE),
    caches.open(RUNTIME_CACHE),
  ]);
  const documents = await Promise.all(
    SHELL_DOCUMENTS.map(async (pathname) => {
      // Bypass the HTTP cache for the shell HTML. A stale cached document can
      // reference hashed chunks that no longer exist, which makes fetchAndStore
      // throw for the missing chunk and rejects the whole install.
      const response = await fetch(pathname, { cache: "no-cache" });
      if (!response.ok) {
        throw new Error(`Failed to precache ${pathname}: ${response.status}`);
      }
      return { pathname, response, html: await response.clone().text() };
    }),
  );
  const generatedAssets = new Set(documents.flatMap(({ html }) => documentAssetUrls(html)));

  // Store a document only after all of its generated dependencies are safe.
  // This avoids publishing cached HTML that points at unavailable JS/CSS.
  await Promise.all([...generatedAssets].map((url) => fetchAndStore(runtimeCache, url)));
  await Promise.all(documents.map(({ pathname, response }) => shellCache.put(pathname, response)));

  // The manifest is what makes the app installable, so it stays mandatory. The
  // icons are cosmetic and several are build-generated rather than committed, so
  // they are best-effort for the same reason as the databases below: a deploy
  // missing one PNG must not reject install and silently leave the PWA with no
  // offline support at all. Registration failures are only logged.
  await fetchAndStore(runtimeCache, SHELL_STATIC_ASSETS[0]);
  await Promise.allSettled(
    SHELL_STATIC_ASSETS.slice(1).map((url) => fetchAndStore(runtimeCache, url)),
  );

  // Database precaching is best-effort: the core search DB is normally
  // present, while the split embeddings DB may be intentionally omitted.
  // Either way, a missing optional data file must not prevent PWA install.
  await Promise.allSettled(PRECACHE_DATA_PATHS.map((url) => fetchAndStore(runtimeCache, url)));
};

const cacheFirst = async (request, cacheName) => {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }

  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone()).catch(() => {
      // Cache quota or storage failures must not hide a valid response.
    });
  }
  return response;
};

const staleWhileRevalidate = async (request, cacheName, event) => {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const networkPromise = fetch(request)
    .then(async (response) => {
      if (response.ok) {
        await cache.put(request, response.clone()).catch(() => {
          // Cache quota or storage failures must not hide a valid response.
        });
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    // respondWith may settle immediately with the stale response. Keep the
    // worker alive separately until its background revalidation is stored.
    event.waitUntil(networkPromise);
    return cached;
  }
  return (await networkPromise) ?? new Response(null, { status: 504 });
};

const networkFirst = async (
  request,
  cacheName,
  {
    fallbackOnErrorResponse = false,
    fallbackRequest,
    requireFresh = false,
    waitForCache = false,
    cacheKey,
    event,
  } = {},
) => {
  const cache = await caches.open(cacheName);
  const matchFallback = async () =>
    (await cache.match(request)) ?? (fallbackRequest ? await cache.match(fallbackRequest) : null);
  let response;
  try {
    response = await fetchWithNetworkDeadline(request);
  } catch (_error) {
    if (requireFresh) throw _error;
    const cached = await matchFallback();
    if (cached) {
      return cached;
    }
    throw _error;
  }

  if (!response.ok && fallbackOnErrorResponse && !requireFresh) {
    const cached = await matchFallback();
    return cached ?? response;
  }

  if (response.ok) {
    const store = cache.put(cacheKey ?? request, response.clone()).catch(() => {
      // Cache quota or storage failures must not hide a valid network response.
    });
    if (waitForCache) {
      // Keep the respondWith promise pending until the offline fallback is
      // safely stored. A worker may be terminated once that promise settles.
      await store;
    } else if (event) {
      // respondWith settles as soon as the response is returned, so hold the
      // worker open separately until the write lands, as staleWhileRevalidate
      // does. Otherwise the document may never reach the cache.
      event.waitUntil(store);
    }
  }
  return response;
};

self.addEventListener("install", (event) => {
  event.waitUntil(installOfflineShell());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("snapshots-pwa-") && key !== SHELL_CACHE && key !== RUNTIME_CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") {
    return;
  }

  const url = new URL(event.request.url);
  if (!isSameOrigin(url)) {
    return;
  }

  // Deployment metadata must never fall back to a cached build, even when
  // opened directly as a document.
  if (url.pathname === "/fun/meta.json") {
    return;
  }

  // Opening an album asset in its own tab changes the request destination to
  // "document". Keep those /data/ navigations out of SHELL_CACHE as well as
  // the ordinary image/video requests handled farther below.
  if (event.request.mode === "navigate" && url.pathname.startsWith("/data/")) {
    return;
  }

  if (event.request.mode === "navigate") {
    // Key the document by pathname. The slideshow is configured entirely through
    // the query string, and every distinct one returns the same shell HTML, so
    // storing per full URL would grow the cache without bound and never be read
    // back — the offline fallback already matches on pathname.
    event.respondWith(
      networkFirst(event.request, SHELL_CACHE, {
        fallbackOnErrorResponse: true,
        fallbackRequest: url.pathname,
        cacheKey: url.pathname,
        event,
      }),
    );
    return;
  }

  if (SHELL_STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(cacheFirst(event.request, RUNTIME_CACHE));
    return;
  }

  // This build-derived index has a stable public URL. Always revalidate it so
  // a data-only deployment cannot be hidden by the long-lived media cache;
  // networkFirst still provides the most recent copy while offline.
  if (url.pathname === "/data/map-search-index.json") {
    event.respondWith(
      networkFirst(event.request, RUNTIME_CACHE, {
        fallbackOnErrorResponse: true,
        waitForCache: true,
      }),
    );
    return;
  }

  // The worker modules live beneath the installed MapLibre version so even an
  // older controlling service worker misses its cache after an upgrade. Keep
  // all vendor paths network-first as a second defence: it repairs a truncated
  // cached copy and protects readers whose older bundle still requests the
  // legacy stable paths. The failure is quiet and total — the worker fetches
  // the tiles, so a worker that does not come up leaves the map at "ready" with
  // a blank basemap. Keep the cache as the offline fallback.
  if (isVendoredWorker(url)) {
    event.respondWith(
      networkFirst(event.request, RUNTIME_CACHE, {
        fallbackOnErrorResponse: true,
        event,
      }),
    );
    return;
  }

  if (isOfflineDataPath(url)) {
    // A forced refresh promotes a new catalogue version on success. Returning
    // yesterday's bytes would suppress retries and could mix core and vectors.
    // Stream immediately so the loader sees progress throughout a large download.
    event.respondWith(
      networkFirst(event.request, RUNTIME_CACHE, {
        fallbackOnErrorResponse: true,
        requireFresh: event.request.cache === "no-store",
        event,
      }),
    );
    return;
  }

  // Only slideshow photographs get the bounded outage buffer. Map/gallery
  // thumbnails retain the native HTTP-cache path, including in Firefox.
  if (
    event.request.destination === "image" &&
    url.pathname.startsWith("/data/albums/") &&
    url.pathname.endsWith(".avif")
  ) {
    let referrerPath = "";
    try {
      referrerPath = new URL(event.request.referrer).pathname;
    } catch {
      /* no referrer */
    }
    if (referrerPath === "/slideshow") {
      event.respondWith(recentSlideshowPhoto(event));
      return;
    }
  }

  // Remaining album media and generated data belong to the browser HTTP cache.
  // Cache Storage duplicated hundreds of megabytes of compressed media, added
  // response plumbing to the thumbnail fast path, and made a dense Firefox map
  // compete with background Cache API writes. Returning without respondWith()
  // leaves the request on the browser's native network/cache path. The offline
  // shell, databases and the bounded slideshow buffer are handled above.
  if (
    event.request.destination === "image" ||
    event.request.destination === "video" ||
    event.request.destination === "audio" ||
    url.pathname.startsWith("/data/")
  ) {
    return;
  }

  // Destination stays the primary classifier, but it cannot be the only one. A
  // WebAssembly binary is fetched by its own glue code with an empty
  // destination, and a worker chunk arrives as "worker", so neither matches the
  // destinations below. Both are also loaded at runtime rather than named in the
  // HTML, so install cannot discover them either. Without the extension check,
  // SQLite's wasm is the one required artifact left uncached: a cold offline
  // start restores the shell and the database, then cannot initialise to read
  // it. Matching on extension keeps this renderer-neutral — no framework-owned
  // URL prefix is involved.
  if (
    event.request.destination === "script" ||
    event.request.destination === "style" ||
    event.request.destination === "font" ||
    isGeneratedAsset(url)
  ) {
    event.respondWith(staleWhileRevalidate(event.request, RUNTIME_CACHE, event));
  }
});
