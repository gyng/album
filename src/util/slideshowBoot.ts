const AUTOMATIC_RELOAD_KEY = "slideshow-automatic-reload";

/** Leave word for the document about to replace this one that nobody asked for
 * the reload. Session storage, so another tab's launch is not affected. */
export const markAutomaticReload = (): void => {
  try {
    window.sessionStorage.setItem(AUTOMATIC_RELOAD_KEY, "1");
  } catch {
    // Storage can be refused; the reload still has to happen.
  }
};

/** Whether this document replaced a running slideshow rather than being opened.
 * `shellVersion` is on every frame the shell swaps in and never on its first,
 * and shells already running before this existed send it too. */
export const takeReplacementBoot = (): boolean => {
  if (new URLSearchParams(window.location.search).has("shellVersion")) return true;
  try {
    const marked = window.sessionStorage.getItem(AUTOMATIC_RELOAD_KEY) !== null;
    window.sessionStorage.removeItem(AUTOMATIC_RELOAD_KEY);
    return marked;
  } catch {
    return false;
  }
};

/** Content appearing or moving under a resting cursor makes the browser send
 * enter and move events of its own. Only a hand moves the cursor a distance. */
export const isRealMouseMove = (event: { movementX: number; movementY: number }): boolean =>
  Boolean(event.movementX || event.movementY);
