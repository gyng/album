// What each touch does to the slideshow. Kept with the device rather than in
// links and presets: it is about the hand, not the pictures.

export const TOUCH_ACTIONS = ["next", "previous", "controls", "pause", "remix", "none"] as const;
export type TouchAction = (typeof TOUCH_ACTIONS)[number];

export type TouchBindings = {
  tap: TouchAction;
  /** A tap in the left third or so. */
  tapLeft: TouchAction;
  /** `pause` lasts as long as the finger rests; anything else happens once. */
  hold: TouchAction;
  swipeLeft: TouchAction;
  swipeRight: TouchAction;
  swipeUp: TouchAction;
  swipeDown: TouchAction;
};
export type Touch = keyof TouchBindings;

export const DEFAULT_BINDINGS: TouchBindings = {
  tap: "next",
  tapLeft: "previous",
  hold: "pause",
  swipeLeft: "next",
  swipeRight: "previous",
  swipeUp: "remix",
  swipeDown: "controls",
};
export const TOUCHES = Object.keys(DEFAULT_BINDINGS) as Touch[];
export const BINDINGS_STORAGE_KEY = "slideshow-touch";

/** The first touch that opens the controls. There is always one: see `knownBindings`. */
export const touchForControls = (bindings: TouchBindings): Touch =>
  TOUCHES.find((touch) => bindings[touch] === "controls") ?? "swipeDown";

/** Whether this is the one touch that opens the controls, so must go on doing so. */
export const isOnlyWayToControls = (bindings: TouchBindings, touch: Touch): boolean =>
  TOUCHES.every((other) => (bindings[other] === "controls") === (other === touch));

/**
 * A stored record made whole. A touch screen has no other way to the controls,
 * and so to these settings, so a record that leaves none is given one.
 */
export const knownBindings = (stored: unknown): TouchBindings => {
  const given = (typeof stored === "object" && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >;
  const bindings = Object.fromEntries(
    TOUCHES.map((touch) => [
      touch,
      (TOUCH_ACTIONS as readonly unknown[]).includes(given[touch])
        ? given[touch]
        : DEFAULT_BINDINGS[touch],
    ]),
  ) as TouchBindings;
  return TOUCHES.some((touch) => bindings[touch] === "controls")
    ? bindings
    : { ...bindings, swipeDown: "controls" };
};
