import { getSlideshowTouchTapAction } from "./slideshowTouch";

describe("getSlideshowTouchTapAction", () => {
  it("advances on right-side taps", () => {
    expect(
      getSlideshowTouchTapAction({
        clientX: 800,
        bounds: { left: 0, width: 1000 },
        canGoPrevious: true,
      }),
    ).toBe("next");
  });

  it("goes previous on left-side taps when history is available", () => {
    expect(
      getSlideshowTouchTapAction({
        clientX: 120,
        bounds: { left: 0, width: 1000 },
        canGoPrevious: true,
      }),
    ).toBe("previous");
  });

  it("advances on left-side taps when there is no previous photo", () => {
    expect(
      getSlideshowTouchTapAction({
        clientX: 120,
        bounds: { left: 0, width: 1000 },
        canGoPrevious: false,
      }),
    ).toBe("next");
  });
});
