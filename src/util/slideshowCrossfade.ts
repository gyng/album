// Pure helpers for the slideshow photo cross-fade. The slideshow renders a
// keyed STACK of layers (like a now-playing widget): the newest layer fades in
// once decoded while older layers fade out, each a stable keyed element so an
// advance mid-fade reverses smoothly instead of jumping. The React wiring (rAF
// reveal, decode tracking, transitionend removal) lives in screens/slideshow.

export type SlideCell = {
  path: string;
  src: string;
  /**
   * "video" when this cell is a clip that should play, in place of the still
   * its `src` names. Absent for every photograph — and for a clip whose
   * playback is switched off, whose slide is its poster frame exactly as it was
   * before clips could play at all.
   */
  mediaKind?: "video";
};

export type SlideSnapshot = {
  // Whether the slide is a remix grid (more than one cell).
  remix: boolean;
  // Cells in render order, seed first. Always at least one. `path` keys the
  // remix-grid reveal hook; `src` is what the <img> loads.
  cells: SlideCell[];
};

export type CrossfadeLayer = {
  // Stable identity (the slideKey) — keeps the DOM element across the layer's
  // life so its opacity transition is continuous through in→out reversals.
  key: string;
  slide: SlideSnapshot;
  // Moving a node within the DOM can cancel its running CSS transition.
  // Keep paint order stable even when Previous changes the logical top.
  mountOrder?: number;
  // true → at/animating-to full opacity (held or fading in); false → fading out
  // or not yet revealed.
  loaded: boolean;
  // Still contributing pixels until transitionend, unlike an undecoded slide.
  fadingOut?: boolean;
  // A completed swipe stays displaced until this layer is removed. Its exit
  // can finish before the opacity fade, and a new gesture must not centre it.
  exit?: { pendingX: number; targetX: number };
};

// Build a snapshot of the slide on screen. Drops cells with no src (e.g. async
// remix companions that haven't resolved). Returns null if nothing to show.
export const buildSlideSnapshot = (
  cells: ReadonlyArray<SlideCell | null | undefined>,
): SlideSnapshot | null => {
  const valid = cells.filter((cell): cell is SlideCell => Boolean(cell && cell.src));
  if (valid.length === 0) return null;
  return { remix: valid.length > 1, cells: valid };
};

// One cell's part of a slide's identity. A playing clip is not the same slide
// as its poster still even though both name the same URL, so the clip marker
// rides along in the key: toggling clip playback cross-fades instead of reusing
// an element of the wrong kind.
const cellKeyOf = (cell: SlideCell): string =>
  cell.mediaKind === "video" ? `${cell.src}#video` : cell.src;

// Stable identity for a slide: its cell keys joined. Changes on a normal
// advance, when a single photo gains async remix companions, and when a cell
// swaps between a still and a clip — so all three push a fresh layer.
export const slideKeyOf = (snapshot: SlideSnapshot | null): string | null =>
  snapshot ? snapshot.cells.map(cellKeyOf).join("|") : null;

// A rapid advance can arrive while two slides are still blending. Keep
// both under the pending slide, dropping unseen intermediates and bounding
// the stack even when a browser suppresses transitionend.
const cap = (layers: CrossfadeLayer[]): CrossfadeLayer[] => {
  if (layers.length <= 2 && !layers.at(-1)?.loaded) return layers;
  return [
    ...layers
      .slice(0, -1)
      .filter((layer) => layer.loaded || layer.fadingOut)
      .slice(-2),
    ...layers.slice(-1),
  ];
};

// Push the new current slide as the top layer (hidden, fading in next). If the
// top already has this key, just refresh its snapshot (companions resolved).
export const pushLayer = (
  layers: CrossfadeLayer[],
  key: string,
  slide: SlideSnapshot,
): CrossfadeLayer[] => {
  const top = layers[layers.length - 1];
  if (top && top.key === key) {
    return layers.map((layer) => (layer.key === key ? { ...layer, slide } : layer));
  }
  // Reuse the same node and reveal state so returning before decode never blanks
  // the photograph that was already visible. Do not carry its old exit:
  // returning to this photograph makes it the centred current slide again.
  const existing = layers.find((layer) => layer.key === key);
  const mountOrder =
    existing?.mountOrder ?? Math.max(0, ...layers.map((layer) => layer.mountOrder ?? 0)) + 1;
  return cap([
    ...layers.filter((layer) => layer.key !== key),
    {
      key,
      slide,
      mountOrder,
      loaded: existing?.loaded ?? false,
      ...(existing?.fadingOut ? { fadingOut: true } : {}),
    },
  ]);
};

// A third slide can decode during a dissolve. Starting another fade then
// would reverse the half-visible middle layer on a shorter CSS timeline.
// Backtracking within the same pair can reverse both together immediately.
export const waitingForFade = (layers: CrossfadeLayer[]) =>
  layers.some((layer) => layer.fadingOut && layer !== layers.at(-1));

export const revealLayers = (layers: CrossfadeLayer[], key: string): CrossfadeLayer[] => {
  const top = layers.at(-1);
  if (!top || top.key !== key || top.loaded) return layers;
  const previous = layers.find((layer) => layer.loaded);
  const incoming = { ...top, loaded: true };
  delete incoming.fadingOut;
  return previous ? [{ ...previous, loaded: false, fadingOut: true }, incoming] : [incoming];
};

// Remove a layer that has finished fading out (called from its transitionend).
export const removeLayer = (layers: CrossfadeLayer[], key: string): CrossfadeLayer[] =>
  layers.filter((layer) => layer.key !== key);
