import { RECENT_SLIDESHOW_CACHE } from "./recentSlideshowPhotos";

export type OfflineReading = {
  availableBytes: number | null;
  photos: number | null;
  shell: boolean | null;
  catalogue: string;
  embeddings: string;
};

async function availableStorage() {
  try {
    const { usage, quota } = await navigator.storage.estimate();
    return usage === undefined || quota === undefined ? null : Math.max(0, quota - usage);
  } catch {
    return null;
  }
}

export function describeCachedDatabase(response: Response | undefined) {
  if (!response) return "Not cached";
  const modified = response.headers.get("last-modified");
  const stamp = Date.parse(modified ?? response.headers.get("date") ?? "");
  if (!Number.isFinite(stamp)) return "Cached, date unknown";
  return (modified ? "Modified " : "Retrieved ") + new Date(stamp).toLocaleString("en-GB");
}

// Only the active worker's generation can serve a restart. Inspect headers
// without downloading databases or consuming their (potentially large) bodies.
export async function readOfflineStatus(core: string, vectors: string): Promise<OfflineReading> {
  const result: OfflineReading = {
    availableBytes: await availableStorage(),
    photos: null,
    shell: null,
    catalogue: "Unknown",
    embeddings: "Unknown",
  };
  try {
    const keys = await caches.keys();
    result.photos = keys.includes(RECENT_SLIDESHOW_CACHE)
      ? (await (await caches.open(RECENT_SLIDESHOW_CACHE)).keys()).length
      : 0;
    const worker = navigator.serviceWorker?.controller;
    if (!worker) {
      result.shell = false;
      return result;
    }
    const version = new URL(worker.scriptURL).searchParams.get("v") || "unversioned";
    const prefix = "snapshots-pwa-" + version;
    const shell = prefix + "-shell";
    const cacheName = prefix + "-runtime";
    result.shell =
      keys.includes(shell) &&
      (
        await Promise.all(
          ["/slideshow/shell", "/slideshow"].map((url) => caches.match(url, { cacheName: shell })),
        )
      ).every(Boolean);
    const lookup = async (url: string) =>
      describeCachedDatabase(await caches.match(url, { cacheName }));
    result.catalogue = await lookup(core);
    result.embeddings = await lookup(vectors);
  } catch {
    /* Storage can be blocked independently of the network. */
  }
  return result;
}
