const HOLD_MS = 5000;
const READER_INPUT = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Keeps the page at `top` while it finishes building itself.
 *
 * Going back restores the scroll position at once, but a page whose data
 * arrives afterwards is either too short to hold it, or grows above it and
 * carries the reader thousands of pixels away. Any input from the reader ends
 * it: from then on the page is where they put it. Only a change of height is
 * answered, never a scroll by itself, since dragging the scrollbar need not
 * arrive as input.
 */
export const holdScroll = (top: number): (() => void) => {
  const settle = () => {
    // The browser clamps this to the page's height, so a short page stays as
    // near as it can get until the next growth.
    if (Math.abs(window.scrollY - top) > 1) window.scrollTo(window.scrollX, top);
  };
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(settle);
  const release = () => {
    observer?.disconnect();
    window.clearTimeout(timer);
    for (const type of READER_INPUT) window.removeEventListener(type, release, true);
  };
  const timer = window.setTimeout(release, HOLD_MS);
  observer?.observe(document.body);
  for (const type of READER_INPUT) {
    window.addEventListener(type, release, { capture: true, passive: true });
  }
  settle();
  return release;
};
