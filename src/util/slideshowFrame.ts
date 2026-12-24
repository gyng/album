/** WebKit can stop delivering frames to an iframe during its initial reveal.
 * Keep decoded slides moving, but never use the timer to present while hidden. */
export const scheduleSlideshowFrame = (callback: () => void): (() => void) => {
  let active = true;
  let timer = 0;
  const run = () => {
    if (!active) return;
    active = false;
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    callback();
  };
  const fallback = () => {
    if (document.visibilityState !== "hidden") run();
    else timer = window.setTimeout(fallback, 100);
  };
  const frame = window.requestAnimationFrame(run);
  timer = window.setTimeout(fallback, 100);
  return () => {
    active = false;
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  };
};

/** Finish only a fade that WebKit has not started, after it should have ended.
 * Decoding and the layer's revealed state are checked by the caller first. */
export const finishStalledSlideshowReveal = (element: Element, elapsedMs: number): void => {
  if (document.visibilityState === "hidden") return;
  for (const animation of element.getAnimations?.() ?? []) {
    if (
      !("transitionProperty" in animation) ||
      animation.transitionProperty !== "opacity" ||
      !animation.pending ||
      (animation.currentTime !== null && animation.currentTime !== 0)
    )
      continue;
    const endTime = animation.effect?.getComputedTiming().endTime;
    if (typeof endTime === "number" && Number.isFinite(endTime) && elapsedMs >= endTime + 100)
      animation.finish();
  }
};

/** Give every layer in the stack a settled opacity to fade from.
 *
 * A transition starts from the last style the browser computed. When frames
 * stall, the timer above can reveal a layer whose opacity 0 was never computed,
 * and it appears at once over a photograph still at full strength. Reading the
 * opacity computes it. `finishOverdue` also ends fades that are past their time
 * but never started: reversing one of those blanks the slide. */
export const settleLayerOpacity = (
  top: Element | null,
  { finishOverdue = false }: { finishOverdue?: boolean } = {},
): void => {
  for (const layer of top?.parentElement?.children ?? []) {
    if (finishOverdue) {
      for (const animation of layer.getAnimations?.() ?? []) {
        if ("transitionProperty" in animation && animation.transitionProperty === "opacity")
          animation.finish();
      }
    }
    getComputedStyle(layer).getPropertyValue("opacity");
  }
};

/** Start the fades of one dissolve together. The browser starts each when it is
 * ready, and under load one can end before the other begins, leaving nothing on
 * screen. The first to start gives the rest its start time. */
export const pairLayerFades = (top: Element | null): void => {
  const fades = [...(top?.parentElement?.children ?? [])].flatMap((layer) =>
    (layer.getAnimations?.() ?? []).filter(
      (animation) =>
        "transitionProperty" in animation && animation.transitionProperty === "opacity",
    ),
  );
  if (fades.length < 2) return;
  for (const fade of fades) {
    fade.ready.then(
      () => {
        if (fade.startTime === null) return;
        for (const other of fades) if (other.pending) other.startTime = fade.startTime;
      },
      // Reversed or removed before it began.
      () => {},
    );
  }
};
