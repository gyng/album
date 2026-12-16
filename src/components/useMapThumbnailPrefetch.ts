import React from "react";
import { mapThumbnailSrc } from "../util/mapThumbnail";
import type { MapWorldEntry } from "../util/pageDataTypes";

/**
 * How many thumbnails one warming pass will ask for.
 *
 * A city viewport can hold hundreds of photos, and every request made here
 * competes with the map's own tiles — which the reader is looking at *now*,
 * for images they may never zoom far enough to see. The cap is deliberately
 * around what a screen has room to show at the reveal zoom.
 */
export const THUMBNAIL_PREFETCH_LIMIT = 60;
const MAX_IN_FLIGHT = 8;

/**
 * Fetches marker thumbnails slightly before anything draws them.
 *
 * Crossing the reveal zoom swaps the whole marker path at once: the drawn pins
 * go, a DOM marker each arrives, and every image starts loading from cold. That
 * is the moment the reader is watching, so the loading should have happened
 * before it — by the time the markers mount the browser has the pictures and
 * the fade is a real fade rather than a grid of empty frames filling in.
 *
 * Requests go out through plain `Image` objects rather than the marker's own
 * `<img loading="lazy">`, which cannot help here: there is no element yet.
 */
export const useMapThumbnailPrefetch = (
  photos: readonly Pick<MapWorldEntry, "src">[],
  enabled: boolean,
  limit: number = THUMBNAIL_PREFETCH_LIMIT,
): void => {
  // Every source asked for so far this session. A pan inside the warming band
  // hands over a mostly-overlapping set each time, and a photo the browser has
  // already fetched does not need asking for again.
  const requestedRef = React.useRef<Set<string>>(new Set());
  // The requests still in flight. An `Image` with nothing referring to it is
  // collectable, and a collected one may never finish loading.
  const pendingRef = React.useRef<Set<HTMLImageElement>>(new Set());

  // In-flight downloads can outlive a pan. Let them release a slot to
  // the current viewport, never to the queue they started in.
  const refill = React.useRef<(() => void) | null>(null);
  React.useEffect(() => {
    if (!enabled || typeof Image !== "function") return;

    // Count warm photos towards the limit. Otherwise even a one-pixel
    // movement through a dense city starts another sixty requests.
    const sources = new Set<string>();
    for (const photo of photos) {
      if (sources.size >= limit) break;
      sources.add(mapThumbnailSrc(photo.src.src));
    }
    const queue = sources.values();
    const pending = pendingRef.current;
    const requested = requestedRef.current;
    const start = () => {
      while (pending.size < MAX_IN_FLIGHT) {
        const next = queue.next();
        if (next.done) return;
        const source = next.value;
        if (requested.has(source)) continue;
        requested.add(source);
        const image = new Image();
        pending.add(image);
        image.decoding = "async";
        image.fetchPriority = "low";
        const settle = (event: Event) => {
          if (event.type === "error") requested.delete(source);
          pending.delete(image);
          refill.current?.();
        };
        image.addEventListener("load", settle, { once: true });
        image.addEventListener("error", settle, { once: true });
        image.src = source;
      }
    };
    refill.current = start;
    start();
    return () => {
      refill.current = null;
    };
  }, [enabled, limit, photos]);
};
