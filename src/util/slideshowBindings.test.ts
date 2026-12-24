import {
  DEFAULT_BINDINGS,
  isOnlyWayToControls,
  knownBindings,
  touchForControls,
} from "./slideshowBindings";

describe("touch bindings", () => {
  it("fill in what is missing or misnamed", () => {
    expect(knownBindings(null)).toEqual(DEFAULT_BINDINGS);
    expect(knownBindings({ hold: "remix", tap: "explode" })).toEqual({
      ...DEFAULT_BINDINGS,
      hold: "remix",
    });
  });

  it("always leave a way to the controls", () => {
    expect(knownBindings({ swipeDown: "none" }).swipeDown).toBe("controls");
    expect(knownBindings({ swipeDown: "none", hold: "controls" }).swipeDown).toBe("none");
    expect(isOnlyWayToControls(DEFAULT_BINDINGS, "swipeDown")).toBe(true);
    expect(isOnlyWayToControls(DEFAULT_BINDINGS, "tap")).toBe(false);
    const two = { ...DEFAULT_BINDINGS, hold: "controls" as const };
    expect(isOnlyWayToControls(two, "swipeDown")).toBe(false);
    expect(touchForControls(two)).toBe("hold");
  });
});
