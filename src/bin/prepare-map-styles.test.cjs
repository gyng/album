const fs = require("node:fs");
const path = require("node:path");
const {
  applyOrigin,
  withTransit,
  quietenGalleryChrome,
  withPaletteColours,
} = require("./prepare-map-styles.cjs");

describe("applyOrigin", () => {
  // MapLibre rejects a relative sprite URL outright, so the origin has to be
  // in the document — and it differs between a laptop, a preview and
  // production, which is why it cannot be committed.
  it("fills the origin into every place the template asks for one", () => {
    const filled = applyOrigin(
      '{"sprite":"{{origin}}/map-styles/gallery/sprite","x":"{{origin}}/y"}',
      "https://example.test",
    );

    expect(filled).toBe(
      '{"sprite":"https://example.test/map-styles/gallery/sprite","x":"https://example.test/y"}',
    );
    expect(filled).not.toContain("{{origin}}");
  });

  it("leaves a document with no token alone", () => {
    expect(applyOrigin('{"sprite":"https://cdn.test/sprite"}', "https://example.test")).toBe(
      '{"sprite":"https://cdn.test/sprite"}',
    );
  });
});

// The copied cartography draws heavy rail, light rail and trams — and no
// subways at all: its "Minor rail" layer filters on `subclass`, so
// `class=transit, subclass=subway` is in the tiles and on no layer. That is
// most of the network in Tokyo and all of it in Singapore.
describe("withTransit", () => {
  const style = {
    layers: [
      { id: "ground", type: "background" },
      { id: "roads", type: "line" },
      { id: "labels", type: "symbol" },
    ],
  };

  it("adds the metro under the names, so the names still read over it", () => {
    const layers = withTransit(style, { colour: "#123456" }).layers.map((layer) => layer.id);

    expect(layers).toEqual(["ground", "roads", "Metro", "labels"]);
  });

  it("draws only what runs on rails and is not the mainline", () => {
    const metro = withTransit(style, { colour: "#123456" }).layers.find(
      (layer) => layer.id === "Metro",
    );

    expect(metro.filter).toEqual(["==", "class", "transit"]);
    expect(metro.paint["line-color"]).toBe("#123456");
    expect(metro.paint["line-opacity"]).toBe(0.9);
  });

  it("puts it at the end of a style that writes nothing on itself", () => {
    const bare = { layers: [{ id: "ground", type: "background" }] };

    expect(withTransit(bare, { colour: "#123" }).layers.at(-1).id).toBe("Metro");
  });

  // Each style off the gallery template adds its own after its own tint, so
  // running twice must not stack two of them.
  it("leaves a style that already has one alone", () => {
    const once = withTransit(style, { colour: "#123456" });

    expect(withTransit(once, { colour: "#654321" })).toBe(once);
  });
});

describe("quietenGalleryChrome", () => {
  const quiet = (layer) => quietenGalleryChrome({ layers: [layer] }).layers[0];

  it("puts English first inside whatever expression writes the name", () => {
    const { layout } = quiet({
      id: "Airport",
      layout: { "text-field": ["step", ["zoom"], " ", 12, ["get", "name"]] },
    });
    expect(layout["text-field"][4]).toEqual([
      "coalesce",
      ["get", "name:en"],
      ["get", "name:latin"],
      ["get", "name"],
    ]);
  });

  it("stops borders short of the city block", () => {
    expect(quiet({ id: "Other border" }).filter).toContainEqual(["<=", "admin_level", 6]);
  });
});

describe("withPaletteColours", () => {
  const style = {
    layers: [
      { id: "Highway", paint: { "line-color": "#777777" } },
      { id: "Station", "source-layer": "poi", paint: { "icon-opacity": 0.8 } },
    ],
  };

  it("gives a theme the colours it names, and turns down icons that cannot change", () => {
    const [highway, station] = withPaletteColours(style, {
      motorway: "#a83a33",
      label: "#d8c4bb",
    }).layers;
    expect(highway.paint["line-color"]).toBe("#a83a33");
    expect(station.paint["text-color"]).toBe("#d8c4bb");
    expect(station.paint["icon-opacity"]).toBeLessThan(0.8);
  });

  it("keeps the tint where a palette names nothing", () => {
    expect(withPaletteColours(style, { label: "#000000" }).layers[0].paint["line-color"]).toBe(
      "#777777",
    );
  });
});

describe("finished styles", () => {
  const finishes = fs.readFileSync(
    path.join(__dirname, "../components/map/adapters/maplibre/finishes.ts"),
    "utf8",
  );
  const styles = fs
    .readdirSync(path.join(__dirname, "../public/map-styles"))
    .filter((name) => name.endsWith(".json") && !name.startsWith("theme-"))
    .map((name) => [
      name.replace(".json", ""),
      JSON.parse(fs.readFileSync(path.join(__dirname, "../public/map-styles", name), "utf8")),
    ]);

  it("asks only for finishes the map knows how to draw", () => {
    const asked = styles.flatMap(([, { layers = [] }]) =>
      layers.flatMap(({ metadata }) => metadata?.finish ?? []),
    );

    expect(asked.length).toBeGreaterThan(0);
    for (const finish of asked) expect(finishes).toContain(`\n  ${finish}: {`);
  });
});
