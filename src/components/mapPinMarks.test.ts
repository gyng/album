import { MAP_STYLE_NAMES } from "../util/mapStyles";
import { PIN_REACH, pinMarkFor, pinMarkStyle } from "./mapPinMarks";

describe("pin marks", () => {
  it.each(MAP_STYLE_NAMES)("on %s are the same size to hit and carry the photo's age", (style) => {
    const { body } = pinMarkFor(style);

    expect(body.radius + (body.ring?.width ?? 0)).toBeCloseTo(PIN_REACH);
    expect([body.fill, body.ring?.ink]).toContain("own");
  });

  it("falls back to one mark for a map with none of its own", () => {
    expect(pinMarkFor(null)).toBe(pinMarkFor("gallery"));
    expect(pinMarkFor("neon")).not.toBe(pinMarkFor("gallery"));
  });

  it("draws the same mark in CSS, in the element's own colour", () => {
    const style = pinMarkStyle(pinMarkFor("neon"));

    expect(style.background).toBe("#05060b");
    expect(style.boxShadow).toContain("inset 0 0 0 2.4px currentColor");
  });
});
