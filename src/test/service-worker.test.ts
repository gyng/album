import fs from "node:fs";
import vm from "node:vm";

type FetchEvent = {
  request: {
    method: string;
    url: string;
    mode: string;
    destination: string;
    cache?: RequestCache;
    referrer?: string;
  };
  respondWith: (response: Promise<Response>) => void;
  waitUntil?: (promise: Promise<unknown>) => void;
};

type InstallEvent = {
  waitUntil: (promise: Promise<unknown>) => void;
};

const loadInstallHandler = (
  options: { respondTo?: (input: string) => Promise<Response> | undefined } = {},
) => {
  const handlers = new Map<string, (event: InstallEvent) => void>();
  const cacheByName = new Map<string, { match: jest.Mock; put: jest.Mock }>();
  const open = jest.fn(async (name: string) => {
    const cache = cacheByName.get(name) ?? {
      match: jest.fn().mockResolvedValue(undefined),
      put: jest.fn().mockResolvedValue(undefined),
    };
    cacheByName.set(name, cache);
    return cache;
  });
  const fetchMock = jest.fn(async (input: string) => {
    const override = options.respondTo?.(input);
    if (override) {
      return override;
    }
    if (
      input === "/" ||
      input === "/slideshow" ||
      input === "/slideshow/shell" ||
      input === "/slideshow/diagnostics"
    ) {
      const route =
        input === "/"
          ? "home"
          : input === "/slideshow"
            ? "slideshow"
            : input === "/slideshow/shell"
              ? "shell"
              : "diagnostics";
      return new Response(
        `<link rel="stylesheet" href="/assets/${route}.css"><script src="/assets/${route}.js"></script>`,
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }
    return new Response(`asset ${input}`, { status: 200 });
  });
  const context = {
    URL,
    Response,
    caches: { open, keys: jest.fn().mockResolvedValue([]) },
    fetch: fetchMock,
    self: {
      location: {
        origin: "https://photos.example.com",
        href: "https://photos.example.com/sw.js?v=test-build",
      },
      addEventListener: (name: string, handler: (event: InstallEvent) => void) => {
        handlers.set(name, handler);
      },
      skipWaiting: jest.fn(),
      clients: { claim: jest.fn() },
    },
  };

  vm.runInNewContext(fs.readFileSync("public/sw.js", "utf8"), context);
  return { handler: handlers.get("install")!, cacheByName, fetchMock };
};

const loadActivateHandler = (existingKeys: string[]) => {
  const handlers = new Map<string, (event: InstallEvent) => void>();
  const deleteMock = jest.fn().mockResolvedValue(true);
  const context = {
    URL,
    Response,
    caches: {
      open: jest.fn().mockResolvedValue({
        match: jest.fn().mockResolvedValue(undefined),
        put: jest.fn().mockResolvedValue(undefined),
      }),
      keys: jest.fn().mockResolvedValue(existingKeys),
      delete: deleteMock,
    },
    fetch: jest.fn(),
    self: {
      location: {
        origin: "https://photos.example.com",
        href: "https://photos.example.com/sw.js?v=test-build",
      },
      addEventListener: (name: string, handler: (event: InstallEvent) => void) => {
        handlers.set(name, handler);
      },
      skipWaiting: jest.fn(),
      clients: { claim: jest.fn() },
    },
  };

  vm.runInNewContext(fs.readFileSync("public/sw.js", "utf8"), context);
  return { handler: handlers.get("activate")!, deleteMock };
};

const runActivate = async (existingKeys: string[]) => {
  const { handler, deleteMock } = loadActivateHandler(existingKeys);
  let activatePromise: Promise<unknown> | undefined;
  handler({
    waitUntil: (promise) => {
      activatePromise = promise;
    },
  });
  await activatePromise;
  return (deleteMock.mock.calls as [string][]).map(([key]) => key).sort();
};

const loadFetchHandler = (options: {
  cachedResponse: Response;
  networkResponse?: Response;
  networkError?: Error;
  networkFetch?: (input: unknown, init?: unknown) => Promise<Response>;
  cachePut?: () => Promise<void>;
  cacheMatch?: (request: unknown) => Promise<Response | undefined>;
}): ((event: FetchEvent) => void) => {
  const handlers = new Map<string, (event: FetchEvent) => void>();
  const cache = {
    addAll: jest.fn(),
    delete: jest.fn().mockResolvedValue(false),
    keys: jest.fn().mockResolvedValue([]),
    match: jest.fn(options.cacheMatch ?? (() => Promise.resolve(options.cachedResponse))),
    put: jest.fn(options.cachePut ?? (() => Promise.resolve())),
  };
  const context = {
    setTimeout,
    clearTimeout,
    AbortController,
    URL,
    Response,
    Blob,
    caches: {
      open: jest.fn().mockResolvedValue(cache),
      keys: jest.fn().mockResolvedValue([]),
    },
    fetch: options.networkFetch
      ? jest.fn(options.networkFetch)
      : options.networkError
        ? jest.fn().mockRejectedValue(options.networkError)
        : jest.fn().mockResolvedValue(options.networkResponse),
    self: {
      location: {
        origin: "https://photos.example.com",
        href: "https://photos.example.com/sw.js?v=test-build",
      },
      addEventListener: (name: string, handler: (event: FetchEvent) => void) => {
        handlers.set(name, handler);
      },
      skipWaiting: jest.fn(),
      clients: { claim: jest.fn() },
    },
  };

  vm.runInNewContext(fs.readFileSync("public/sw.js", "utf8"), context);
  const fetchHandler = handlers.get("fetch")!;
  // Expose the context fetch mock so lifetime-scoped behaviour (conditional
  // revalidation, once-per-URL throttling) can be asserted without changing the
  // handler's call signature.
  (fetchHandler as unknown as { fetchMock: jest.Mock }).fetchMock = context.fetch as jest.Mock;
  return fetchHandler;
};

const fetchMockOf = (handler: (event: FetchEvent) => void): jest.Mock =>
  (handler as unknown as { fetchMock: jest.Mock }).fetchMock;

const request = (pathname: string, destination = "") => ({
  method: "GET",
  url: `https://photos.example.com${pathname}`,
  mode: "cors",
  destination,
});

it("rejects a disconnected catalogue refresh even with an older database cached", async () => {
  const handler = loadFetchHandler({
    cachedResponse: new Response("old catalogue"),
    networkError: new Error("disconnected"),
  });
  let response!: Promise<Response>;
  handler({
    request: { ...request("/search.sqlite"), cache: "no-store" },
    respondWith: (value) => {
      response = value;
    },
  });
  await expect(response).rejects.toThrow("disconnected");
});

it.each([404, 503])("preserves HTTP %i on a forced embeddings refresh", async (status) => {
  const network = new Response(null, { status });
  const handler = loadFetchHandler({
    cachedResponse: new Response("old vectors"),
    networkResponse: network,
  });
  let response!: Promise<Response>;
  handler({
    request: { ...request("/search-embeddings.sqlite"), cache: "no-store" },
    respondWith: (value) => {
      response = value;
    },
  });
  await expect(response).resolves.toBe(network);
});

it("streams a database to the loader while keeping the offline write alive", async () => {
  let finish!: () => void;
  const write = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const network = new Response("new catalogue");
  const handler = loadFetchHandler({
    cachedResponse: new Response("old catalogue"),
    networkResponse: network,
    cachePut: () => write,
  });
  let response!: Promise<Response>;
  let stored!: Promise<unknown>;
  handler({
    request: { ...request("/search.sqlite"), cache: "no-store" },
    respondWith: (value) => {
      response = value;
    },
    waitUntil: (value) => {
      stored = value;
    },
  });
  const nextTurn = new Promise<void>((resolve) => setImmediate(resolve));
  try {
    await expect(Promise.race([response, nextTurn])).resolves.toBe(network);
    expect(stored).toBeDefined();
  } finally {
    finish();
    await stored;
  }
});

it("falls back to a cached database when the network never answers", async () => {
  jest.useFakeTimers();
  try {
    const handler = loadFetchHandler({
      cachedResponse: new Response("offline db"),
      networkFetch: () => new Promise(() => {}),
    });
    let response!: Promise<Response>;
    handler({
      request: request("/search.sqlite"),
      respondWith: (value) => {
        response = value;
      },
    });
    await jest.advanceTimersByTimeAsync(8001);
    expect(await (await response).text()).toBe("offline db");
  } finally {
    jest.useRealTimers();
  }
});

it("serves a recently viewed slideshow photo offline without intercepting gallery images", async () => {
  const handler = loadFetchHandler({
    cachedResponse: new Response("cached photograph"),
    networkError: new Error("offline"),
  });
  let response: Promise<Response> | undefined;
  const imageRequest = {
    ...request("/data/albums/test-simple/.resized_images/photo.jpg%401600.avif", "image"),
    referrer: "https://photos.example.com/slideshow?mode=random",
  };
  handler({
    request: imageRequest,
    respondWith: (value) => {
      response = value;
    },
  });
  expect(response).toBeDefined();
  expect(await (await response!).text()).toBe("cached photograph");
  const untouched = jest.fn();
  handler({
    request: { ...imageRequest, referrer: "https://photos.example.com/map" },
    respondWith: untouched,
  });
  expect(untouched).not.toHaveBeenCalled();
});

it("bounds the rolling photo cache by count and entry size, and never stores error bodies", async () => {
  const entries = new Map<string, Response>();
  const keyOf = (request: { url: string }) => request.url;
  const cache = {
    keys: async () => [...entries.keys()].map((url) => ({ url })),
    match: async (request: { url: string }) => entries.get(keyOf(request))?.clone(),
    delete: async (request: { url: string }) => entries.delete(keyOf(request)),
    put: async (request: { url: string }, response: Response) => {
      entries.set(keyOf(request), response);
    },
  };
  const handlers = new Map<string, (event: FetchEvent) => void>();
  let payload = new Response("photo", { headers: { "content-type": "image/avif" } });
  vm.runInNewContext(fs.readFileSync("public/sw.js", "utf8"), {
    URL,
    Response,
    Blob,
    setTimeout,
    clearTimeout,
    AbortController,
    caches: { open: async () => cache },
    fetch: async () => payload.clone(),
    self: {
      location: {
        origin: "https://photos.example.com",
        href: "https://photos.example.com/sw.js?v=test",
      },
      addEventListener: (name: string, handler: (event: FetchEvent) => void) =>
        handlers.set(name, handler),
    },
  });
  const load = async (name: string) => {
    let result!: Promise<Response>;
    const writes: Promise<unknown>[] = [];
    handlers.get("fetch")!({
      request: {
        ...request(`/data/albums/test-simple/${name}.avif`, "image"),
        referrer: "https://photos.example.com/slideshow",
      },
      respondWith: (response) => {
        result = response;
      },
      waitUntil: (promise) => {
        writes.push(promise);
      },
    });
    const response = await result;
    await response.arrayBuffer();
    await Promise.all(writes);
  };
  for (let i = 0; i < 26; i++) await load(String(i));
  expect(entries.size).toBe(24);
  expect([...entries.keys()].some((url) => url.endsWith("/0.avif"))).toBe(false);
  payload = new Response(new Uint8Array(2 * 1024 * 1024 + 1), {
    headers: { "content-type": "image/avif" },
  });
  await load("oversized");
  payload = new Response("not a photo", { status: 503 });
  await load("error");
  expect(entries.size).toBe(24);
  expect([...entries.keys()].some((url) => /oversized|error/.test(url))).toBe(false);
});

it("bounds pending offline photo writes without delaying playback when storage stalls", async () => {
  let finishWrite!: () => void;
  const storage = new Promise<void>((resolve) => {
    finishWrite = resolve;
  });
  const cachePut = jest.fn(() => storage);
  const handler = loadFetchHandler({
    cachedResponse: new Response("offline"),
    networkFetch: async () => new Response("photo", { headers: { "content-type": "image/avif" } }),
    cachePut,
  });
  const writes: Promise<unknown>[] = [];
  const play = async (index: number) => {
    let response!: Promise<Response>;
    handler({
      request: {
        ...request(`/data/albums/test-simple/${index}.avif`, "image"),
        referrer: "https://photos.example.com/slideshow",
      },
      respondWith: (value) => {
        response = value;
      },
      waitUntil: (write) => {
        writes.push(write);
      },
    });
    return (await response).text();
  };

  const photographs = await Promise.all(Array.from({ length: 30 }, (_, index) => play(index)));
  expect(photographs.every((photo) => photo === "photo")).toBe(true);
  expect(writes).toHaveLength(6);
  finishWrite();
  await Promise.all(writes);
  await play(30);
  await Promise.all(writes);
  expect(cachePut).toHaveBeenCalledTimes(7);
});

describe("service worker data caching", () => {
  it("precaches the slideshow document and its generated runtime assets", async () => {
    const { handler, cacheByName, fetchMock } = loadInstallHandler();
    let installPromise: Promise<unknown> | undefined;

    handler({
      waitUntil: (promise) => {
        installPromise = promise;
      },
    });
    await installPromise;

    // Shell documents bypass the HTTP cache so a stale HTML referencing dead
    // hashed chunks cannot reject the install.
    expect(fetchMock).toHaveBeenCalledWith("/slideshow", { cache: "no-cache" });
    expect(fetchMock).toHaveBeenCalledWith("/slideshow/shell", { cache: "no-cache" });
    expect(fetchMock).toHaveBeenCalledWith("https://photos.example.com/assets/slideshow.js");
    expect(fetchMock).toHaveBeenCalledWith("https://photos.example.com/assets/slideshow.css");
    expect(cacheByName.get("snapshots-pwa-test-build-shell")?.put).toHaveBeenCalledWith(
      "/slideshow",
      expect.any(Response),
    );
    expect(cacheByName.get("snapshots-pwa-test-build-shell")?.put).toHaveBeenCalledWith(
      "/slideshow/shell",
      expect.any(Response),
    );
    // The diagnostics report is most needed on a kiosk that has just failed —
    // including one that failed because it is offline.
    expect(cacheByName.get("snapshots-pwa-test-build-shell")?.put).toHaveBeenCalledWith(
      "/slideshow/diagnostics",
      expect.any(Response),
    );
    expect(cacheByName.get("snapshots-pwa-test-build-runtime")?.put).toHaveBeenCalledWith(
      "https://photos.example.com/assets/slideshow.js",
      expect.any(Response),
    );
    expect(cacheByName.get("snapshots-pwa-test-build-runtime")?.put).toHaveBeenCalledWith(
      "/pwa-icon.svg",
      expect.any(Response),
    );
    expect(cacheByName.has("snapshots-pwa-images")).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith("/search.sqlite");
    expect(fetchMock).toHaveBeenCalledWith("/search-embeddings.sqlite");
  });

  it("deletes superseded build generations on activation", async () => {
    // Without this the hashed chunks of every past deploy accumulate until the
    // origin hits its storage quota, at which point cache writes start failing
    // silently and the PWA simply stops restarting offline.
    const deleted = await runActivate([
      "snapshots-pwa-oldsha-shell",
      "snapshots-pwa-oldsha-runtime",
      "snapshots-pwa-test-build-shell",
      "snapshots-pwa-test-build-runtime",
    ]);

    expect(deleted).toEqual(["snapshots-pwa-oldsha-runtime", "snapshots-pwa-oldsha-shell"]);
  });

  it("keeps the current generation and foreign caches on activation", async () => {
    // Deleting the caches the worker just installed would leave it unable to
    // restart offline at all, and the origin's other caches are not ours.
    const deleted = await runActivate([
      "snapshots-pwa-test-build-shell",
      "snapshots-pwa-test-build-runtime",
      "some-other-app-cache",
    ]);

    expect(deleted).toEqual([]);
  });

  it("deletes the retired persistent media cache on activation", async () => {
    // The browser HTTP cache now owns album media. Leaving the old Cache
    // Storage library behind would retain up to thousands of large variants
    // forever despite no request path reading them.
    const deleted = await runActivate([
      "snapshots-pwa-images",
      "snapshots-pwa-oldsha-shell",
      "snapshots-pwa-test-build-shell",
    ]);

    expect(deleted).toEqual(["snapshots-pwa-images", "snapshots-pwa-oldsha-shell"]);
  });

  it("stores a document only once its generated assets are cached", async () => {
    // Publishing the HTML first would leave a cached document pointing at JS
    // that never arrived, so an offline restart renders a blank page.
    let releaseAsset: (() => void) | undefined;
    const assetGate = new Promise<void>((resolve) => {
      releaseAsset = resolve;
    });
    const { handler, cacheByName } = loadInstallHandler({
      respondTo: (input) =>
        input.endsWith(".js")
          ? assetGate.then(() => new Response("js", { status: 200 }))
          : undefined,
    });
    let installPromise: Promise<unknown> | undefined;

    handler({
      waitUntil: (promise) => {
        installPromise = promise;
      },
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(cacheByName.get("snapshots-pwa-test-build-shell")?.put).not.toHaveBeenCalled();

    releaseAsset?.();
    await installPromise;

    expect(cacheByName.get("snapshots-pwa-test-build-shell")?.put).toHaveBeenCalledWith(
      "/slideshow",
      expect.any(Response),
    );
  });

  it("installs when a build-generated icon is missing", async () => {
    // The icons are cosmetic and generated at build time. Rejecting install over
    // one missing PNG would silently leave the PWA with no offline support,
    // since registration failures are only logged.
    const { handler } = loadInstallHandler({
      respondTo: (input) =>
        input === "/pwa-icon-192.png"
          ? Promise.resolve(new Response("", { status: 404 }))
          : undefined,
    });
    let installPromise: Promise<unknown> | undefined;

    handler({
      waitUntil: (promise) => {
        installPromise = promise;
      },
    });

    await expect(installPromise).resolves.not.toThrow();
  });

  it("installs when the optional embeddings database is absent", async () => {
    const { handler } = loadInstallHandler({
      respondTo: (input) =>
        input === "/search-embeddings.sqlite"
          ? Promise.resolve(new Response("", { status: 404 }))
          : undefined,
    });
    let installPromise: Promise<unknown> | undefined;

    handler({
      waitUntil: (promise) => {
        installPromise = promise;
      },
    });

    await expect(installPromise).resolves.not.toThrow();
  });

  it("refuses to install without the app manifest", async () => {
    // The manifest is what makes the app installable, so unlike the icons it is
    // not best-effort: a PWA cached without it is not worth having.
    const { handler } = loadInstallHandler({
      respondTo: (input) =>
        input === "/manifest.webmanifest"
          ? Promise.resolve(new Response("", { status: 404 }))
          : undefined,
    });
    let installPromise: Promise<unknown> | undefined;

    handler({
      waitUntil: (promise) => {
        installPromise = promise;
      },
    });

    await expect(installPromise).rejects.toThrow(/manifest\.webmanifest/);
  });

  it("caches WebAssembly, which is fetched with an empty destination", async () => {
    // SQLite's wasm is requested by its own glue code, so it carries no request
    // destination and is named nowhere in the HTML for install to discover. Left
    // uncached it is the one artifact that breaks a cold offline start: the
    // shell and the database both restore, then SQLite cannot initialise.
    const wasm = new Response("wasm bytes", { status: 200 });
    const fetchHandler = loadFetchHandler({
      cachedResponse: undefined as unknown as Response,
      networkResponse: wasm,
    });
    let responded: Promise<Response> | undefined;

    fetchHandler({
      request: request("/_next/static/media/sqlite3.abc123.wasm"),
      respondWith: (promise) => {
        responded = promise;
      },
      waitUntil: () => {},
    });

    expect(responded).toBeDefined();
    await expect(responded).resolves.toBe(wasm);
  });

  it("serves the vendored map worker from the network, falling back to cache offline", async () => {
    // MapLibre's worker is the one script with a stable, unhashed URL, and the
    // main bundle it pairs with is hashed. Served stale-while-revalidate, a
    // cached copy — stale from an upgrade, or truncated by a bad moment on the
    // network — keeps being handed out, and the symptom is a map that reaches
    // "ready" and never "loaded": the worker fetches the tiles, so when it does
    // not come up the basemap stays blank. Fresh whenever the network answers.
    const network = new Response("current worker");
    const cached = new Response("older worker");
    const online = loadFetchHandler({ cachedResponse: cached, networkResponse: network });
    let fresh: Promise<Response> | undefined;
    online({
      request: request("/vendor/maplibre-gl/6.0.0/maplibre-gl-worker.mjs"),
      respondWith: (response) => {
        fresh = response;
      },
      waitUntil: () => {},
    });
    await expect(fresh).resolves.toBe(network);

    const offline = loadFetchHandler({
      cachedResponse: cached,
      networkError: new Error("offline"),
    });
    let fallback: Promise<Response> | undefined;
    offline({
      request: request("/vendor/maplibre-gl/6.0.0/maplibre-gl-shared.mjs"),
      respondWith: (response) => {
        fallback = response;
      },
      waitUntil: () => {},
    });
    await expect(fallback).resolves.toBe(cached);
  });

  it("returns a fresh vendored map worker before its cache write settles", async () => {
    // A rapid Firefox reload can abandon the previous document while its map
    // worker request is still being cached. The replacement document asks for
    // the same worker immediately; making that response wait for Cache Storage
    // strands MapLibre at "ready" with no worker to request tiles.
    let finishCaching!: () => void;
    const caching = new Promise<void>((resolve) => {
      finishCaching = resolve;
    });
    const network = new Response("current worker");
    const fetchHandler = loadFetchHandler({
      cachedResponse: new Response("older worker"),
      networkResponse: network,
      cachePut: () => caching,
    });
    let responsePromise: Promise<Response> | undefined;
    let lifetimePromise: Promise<unknown> | undefined;

    fetchHandler({
      request: request("/vendor/maplibre-gl/6.0.0/maplibre-gl-worker.mjs"),
      respondWith: (response) => {
        responsePromise = response;
      },
      waitUntil: (promise) => {
        lifetimePromise = promise;
      },
    });

    let response: Response | undefined;
    void responsePromise?.then((value) => {
      response = value;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(response).toBe(network);
    expect(lifetimePromise).toBeDefined();

    finishCaching();
    await expect(lifetimePromise).resolves.toBeUndefined();
  });

  it("falls back from a configured slideshow URL to the cached offline shell", async () => {
    const shell = new Response("cached slideshow shell");
    const fetchHandler = loadFetchHandler({
      cachedResponse: shell,
      networkError: new Error("offline"),
      cacheMatch: async (candidate) => (candidate === "/slideshow" ? shell : undefined),
    });
    let responsePromise: Promise<Response> | undefined;

    fetchHandler({
      request: {
        ...request("/slideshow?mode=similar&filter=favourites"),
        mode: "navigate",
      },
      respondWith: (response) => {
        responsePromise = response;
      },
    });

    await expect(responsePromise).resolves.toBe(shell);
  });

  it("caches renderer-generated scripts by destination rather than URL convention", async () => {
    const cached = new Response("cached script");
    const network = new Response("current script");
    const fetchHandler = loadFetchHandler({ cachedResponse: cached, networkResponse: network });
    let responsePromise: Promise<Response> | undefined;

    fetchHandler({
      request: request("/assets/app-a1b2c3.js", "script"),
      waitUntil: () => {},
      respondWith: (response) => {
        responsePromise = response;
      },
    });

    await expect(responsePromise).resolves.toBe(cached);
  });

  it("keeps stale asset revalidation alive until the replacement is stored", async () => {
    let finishCaching!: () => void;
    const caching = new Promise<void>((resolve) => {
      finishCaching = resolve;
    });
    const cached = new Response("cached script");
    const fetchHandler = loadFetchHandler({
      cachedResponse: cached,
      networkResponse: new Response("current script"),
      cachePut: () => caching,
    });
    let responsePromise: Promise<Response> | undefined;
    let lifetimePromise: Promise<unknown> | undefined;

    fetchHandler({
      request: request("/assets/app.js", "script"),
      respondWith: (response) => {
        responsePromise = response;
      },
      waitUntil: (promise) => {
        lifetimePromise = promise;
      },
    });

    await expect(responsePromise).resolves.toBe(cached);
    expect(lifetimePromise).toBeDefined();
    let stored = false;
    void lifetimePromise?.then(() => {
      stored = true;
    });
    await Promise.resolve();
    expect(stored).toBe(false);
    finishCaching();
    await expect(lifetimePromise).resolves.toBeDefined();
  });

  it("revalidates the map search index while retaining an offline fallback", async () => {
    const cached = new Response("stale index");
    const network = new Response("current index");
    const fetchHandler = loadFetchHandler({ cachedResponse: cached, networkResponse: network });
    let responsePromise: Promise<Response> | undefined;

    fetchHandler({
      request: request("/data/map-search-index.json"),
      respondWith: (response) => {
        responsePromise = response;
      },
    });

    await expect(responsePromise).resolves.toBe(network);
  });

  it("retains the slideshow database for offline restarts", async () => {
    const cached = new Response("cached sqlite database");
    const fetchHandler = loadFetchHandler({
      cachedResponse: cached,
      networkError: new Error("offline"),
    });
    let responsePromise: Promise<Response> | undefined;

    fetchHandler({
      request: request("/configured/slideshow-data.sqlite"),
      respondWith: (response) => {
        responsePromise = response;
      },
    });

    await expect(responsePromise).resolves.toBe(cached);
  });

  it.each([
    ["/data/albums/trip/photo.avif", "image"],
    ["/data/albums/trip/clip.mp4", "video"],
    ["/data/albums/trip/sound.m4a", "audio"],
    ["/data/albums/trip/metadata.json", ""],
  ])("leaves browser media caching outside the service worker for %s", (pathname, destination) => {
    const fetchHandler = loadFetchHandler({
      cachedResponse: new Response("retired cache entry"),
      networkResponse: new Response("network media"),
    });
    const respondWith = jest.fn();
    const waitUntil = jest.fn();

    fetchHandler({
      request: request(pathname, destination),
      respondWith,
      waitUntil,
    });

    expect(respondWith).not.toHaveBeenCalled();
    expect(waitUntil).not.toHaveBeenCalled();
    expect(fetchMockOf(fetchHandler)).not.toHaveBeenCalled();
  });

  it.each(["cors", "navigate"])("leaves game metadata outside worker caches in %s mode", (mode) => {
    const handler = loadFetchHandler({ cachedResponse: new Response("old metadata") });
    const respondWith = jest.fn();
    handler({
      request: { ...request("/fun/meta.json"), mode },
      respondWith,
      waitUntil: jest.fn(),
    });
    expect(respondWith).not.toHaveBeenCalled();
    expect(fetchMockOf(handler)).not.toHaveBeenCalled();
  });

  it("does not turn album media opened in a tab into a cached shell document", () => {
    const fetchHandler = loadFetchHandler({
      cachedResponse: new Response("retired cache entry"),
      networkResponse: new Response("network media"),
    });
    const respondWith = jest.fn();

    fetchHandler({
      request: {
        ...request("/data/albums/trip/photo.avif"),
        destination: "document",
        mode: "navigate",
      },
      respondWith,
      waitUntil: jest.fn(),
    });

    expect(respondWith).not.toHaveBeenCalled();
    expect(fetchMockOf(fetchHandler)).not.toHaveBeenCalled();
  });

  it("uses the latest cached index when the network fails or returns an error", async () => {
    const cached = new Response("last good index");
    const rejectedHandler = loadFetchHandler({
      cachedResponse: cached,
      networkError: new Error("offline"),
    });
    let rejectedResponse: Promise<Response> | undefined;
    rejectedHandler({
      request: request("/data/map-search-index.json"),
      respondWith: (response) => {
        rejectedResponse = response;
      },
    });

    await expect(rejectedResponse).resolves.toBe(cached);

    const unavailableHandler = loadFetchHandler({
      cachedResponse: cached,
      networkResponse: new Response("unavailable", { status: 503 }),
    });
    let unavailableResponse: Promise<Response> | undefined;
    unavailableHandler({
      request: request("/data/map-search-index.json"),
      respondWith: (response) => {
        unavailableResponse = response;
      },
    });

    await expect(unavailableResponse).resolves.toBe(cached);
  });

  it("keeps the network-first request alive until its offline copy is stored", async () => {
    let finishCaching!: () => void;
    const caching = new Promise<void>((resolve) => {
      finishCaching = resolve;
    });
    const network = new Response("current index");
    const fetchHandler = loadFetchHandler({
      cachedResponse: new Response("stale index"),
      networkResponse: network,
      cachePut: () => caching,
    });
    let responsePromise: Promise<Response> | undefined;
    fetchHandler({
      request: request("/data/map-search-index.json"),
      respondWith: (response) => {
        responsePromise = response;
      },
    });

    let settled = false;
    void responsePromise?.then(() => {
      settled = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);

    finishCaching();
    await expect(responsePromise).resolves.toBe(network);
  });
});
