const { validateStyleMin } = require("@maplibre/maplibre-gl-style-spec");
const { traceStyle } = require("./traceStyle.cjs");

describe("the slideshow's map", () => {
  const style = traceStyle();

  it.each(["line", "water", "glass", "region"])("is a valid style drawn as %s", (look) => {
    expect(validateStyleMin(traceStyle(look))).toEqual([]);
  });

  it("has no ground, so the photograph shows through it", () => {
    expect(style.layers.filter((layer) => ["background", "fill"].includes(layer.type))).toEqual([]);
  });

  it("puts a shade under its lines, or they are lost on snow", () => {
    const roads = style.layers.findIndex((layer) => layer.id === "roads");
    const shade = style.layers.findIndex((layer) => layer.id === "road-shade");
    expect(shade).toBeGreaterThanOrEqual(0);
    expect(shade).toBeLessThan(roads);
  });
});
