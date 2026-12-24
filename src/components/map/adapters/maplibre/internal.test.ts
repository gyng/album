import { isStyleUsable, popupClearance } from "./internal";
import type { MapRef } from "./types";

/**
 * `isStyleUsable` is the guard in front of every style mutation this adapter
 * makes. These cases pin its decision — which combinations of removed, loading
 * and absent count as usable — and nothing more.
 *
 * They deliberately do not pin the two internal MapLibre properties it reads
 * (`_removed`, `style._loaded`): each case builds its own literal and casts it
 * to `MapRef`, so a rename in MapLibre would leave every one of them passing.
 * What catches that is `tsc`, because `MapRef` is MapLibre's own `Map` type and
 * `internal.ts` reads the properties off it unaliased.
 */
const asMap = (map: Partial<MapRef>): MapRef => map as MapRef;

describe("isStyleUsable", () => {
  it("is false without a map at all", () => {
    expect(isStyleUsable(null)).toBe(false);
  });

  it("is false once the map has been removed, loaded style or not", () => {
    expect(
      isStyleUsable(asMap({ _removed: true, style: { _loaded: true } as MapRef["style"] })),
    ).toBe(false);
  });

  it("is false while the style is still loading", () => {
    expect(
      isStyleUsable(asMap({ _removed: false, style: { _loaded: false } as MapRef["style"] })),
    ).toBe(false);
  });

  it("is false before a style exists", () => {
    expect(isStyleUsable(asMap({ _removed: false }))).toBe(false);
  });

  it("is true for a live map with a loaded style", () => {
    expect(
      isStyleUsable(asMap({ _removed: false, style: { _loaded: true } as MapRef["style"] })),
    ).toBe(true);
  });
});

describe("popupClearance", () => {
  const map = { right: 1100, width: 1100, height: 800 };
  const popup = { width: 220, height: 240 };

  it("keeps a popup off the control rail and the menu", () => {
    const rail = { left: 1016, width: 44 };
    expect(popupClearance({ map, rail, popup, top: 64 })).toEqual({
      top: 64,
      right: 92,
      bottom: 0,
      left: 0,
    });
  });

  it("asks for nothing where there are no controls", () => {
    expect(popupClearance({ map, rail: null, popup, top: 0 }).right).toBe(0);
    const empty = { left: 1100, width: 0 };
    expect(popupClearance({ map, rail: empty, popup, top: 0 }).right).toBe(0);
  });

  // Turned away from one edge, it must still fit before the opposite one.
  it("gives way on a map too small to hold both", () => {
    const phone = { right: 390, width: 390, height: 340 };
    const rail = { left: 330, width: 44 };
    expect(popupClearance({ map: phone, rail, popup, top: 64 })).toMatchObject({
      right: 36,
      top: 0,
    });
    const wide = { ...popup, width: 300 };
    expect(popupClearance({ map: phone, rail, popup: wide, top: 64 }).right).toBe(0);
  });
});
