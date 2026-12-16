import React from "react";

/**
 * How many markers may mount in one frame.
 *
 * A warmed Firefox reload with 91 thumbnails took roughly 500ms to admit them
 * eight at a time, so cached pictures still visibly streamed in. Twenty-four
 * reduces that view to four batches while preserving the stagger that prevents
 * the measured 500–700ms frozen frame when every marker mounts together.
 */
export const MARKER_MOUNT_CHUNK = 24;

/**
 * Lets markers arrive over several frames instead of all in one.
 *
 * Crossing the thumbnail zoom over a dense city mounts every marker in view at
 * once — measured at a 500–700ms frozen frame and ~1.3s of long tasks for 126
 * of them, which is the stall the reader sees as the map lurching rather than
 * zooming. Nothing about that work is avoidable; it is the *simultaneity* that
 * hurts, so this admits a fixed number per frame and lets the rest follow.
 *
 * Departures are not staggered. Unmounting is cheap, and a marker that has left
 * the viewport has no reason to linger.
 */
export const useStaggeredMarkerMounts = <T extends { href: string }>(
  photos: readonly T[],
  chunk: number = MARKER_MOUNT_CHUNK,
  /**
   * Whether these markers are being drawn at all. Below the thumbnail zoom the
   * photos are one GPU layer and no marker exists, so admitting them anyway
   * would quietly spend the entire stagger before the reveal — and then hand
   * the reveal every marker at once, which is the burst this exists to spread.
   */
  enabled: boolean = true,
): T[] => {
  const [admitted, setAdmitted] = React.useState<ReadonlySet<string>>(() => new Set());
  // Derived rather than stored, so a marker that leaves is gone on the very
  // next render without waiting for a frame to be granted.
  // Without frames to spread them over (a test environment), everything mounts.
  const canStagger = typeof requestAnimationFrame === "function";
  // Find the next batch while collecting the mounted pins. Avoid allocating
  // the full list of pending photos again on every frame.
  const { mounted, pending } = React.useMemo(() => {
    const mounted: T[] = [];
    const pending: string[] = [];
    if (enabled) {
      for (const photo of photos) {
        if (!canStagger || admitted.has(photo.href)) mounted.push(photo);
        else if (pending.length < chunk) pending.push(photo.href);
      }
    }
    return { mounted, pending };
  }, [admitted, canStagger, chunk, enabled, photos]);

  // Nothing admitted at all — the map has just been handed a set it has never
  // shown, by a reveal, a filter, or a jump somewhere else entirely. Seeded
  // during this render rather than a frame later, because waiting would read as
  // the map having lost its markers. Converges immediately: the seed is
  // non-empty whenever `photos` is.
  if (enabled && photos.length > 0 && mounted.length === 0) {
    setAdmitted(new Set(pending));
  } else if (enabled && mounted.length < admitted.size) {
    // A pan can lose markers without gaining any. Forget those departures
    // even when there is no pending batch to rebuild the set. Otherwise a
    // reverse pan can mount the entire previous neighbourhood in one frame.
    setAdmitted(new Set(mounted.map((photo) => photo.href)));
  }
  // Forgotten rather than kept while disabled: the next reveal has to stagger
  // from nothing, and holding the set would let it mount everything at once.
  if (!enabled && admitted.size > 0) {
    setAdmitted(new Set());
  }

  React.useEffect(() => {
    if (!pending.length) return;

    const handle = requestAnimationFrame(() => {
      // Departures have already been removed above.
      setAdmitted((current) => {
        const next = new Set(current);
        for (const href of pending) next.add(href);
        return next;
      });
    });

    return () => {
      cancelAnimationFrame(handle);
    };
  }, [pending]);

  return mounted;
};
