// Laminate: the Memphis theme's own map.
//
// Written out rather than composed from a palette, because what makes it is not
// colour: only the buildings big enough to read as furniture are given a
// laminate of their own, and everything they stand among is left plain.

const {
  ABOVE_GROUND,
  NAME,
  SOURCE,
  byZoom,
  fill,
  fontFace,
  from,
  line,
  ofClass,
  pattern,
} = require("./styleParts.cjs");

const INK = "#111111";
const NAVY = "#1b2560";
const FONT = "Archivo Black";

const LAMINATE_FONT_FILES = {
  latin: "archivo-black.woff2",
  "latin-ext": "archivo-black-ext.woff2",
};

/** A road and the ink either side of it. */
const road = (id, classes, colour, width, edge, minzoom = 0) => {
  const filter = ["all", ofClass(...classes), ABOVE_GROUND];
  return [
    line(
      `${id}-casing`,
      "transportation",
      INK,
      byZoom(
        8,
        width * 0.3 + edge,
        12,
        width * 0.6 + edge * 1.3,
        14,
        width + edge * 2,
        17,
        width * 4 + edge * 2,
      ),
      { filter, minzoom },
    ),
    line(
      id,
      "transportation",
      colour,
      byZoom(8, width * 0.3, 12, width * 0.6, 14, width, 17, width * 4),
      {
        filter,
        minzoom,
        layout: { "line-cap": "round" },
      },
    ),
  ];
};

const HEIGHT = ["coalesce", ["get", "render_height"], 7];
/** Tall enough to be a piece of furniture rather than part of the floor. */
const IS_LARGE = [">", HEIGHT, 38];
/** The tiles carry no identity to colour by, so the height picks the laminate. */
const SWATCH = ["%", ["floor", ["to-number", HEIGHT]], 9];

const placeName = (id, classes, size, halo, extra = {}) => ({
  id,
  type: "symbol",
  ...from("place"),
  filter: ofClass(...classes),
  layout: {
    "text-field": extra.upperCase ? ["upcase", NAME] : NAME,
    "text-font": [FONT],
    "text-size": size,
    "text-max-width": 7,
  },
  paint: { "text-color": INK, "text-halo-color": "#ffffff", "text-halo-width": halo },
});

/**
 * @param {{ spriteUrl: string, tiles: string, glyphs: string, attribution: string }} options
 * @returns {object} a complete style document.
 */
const laminateStyle = ({ spriteUrl, tiles, glyphs, attribution }) => ({
  version: 8,
  name: "Laminate",
  glyphs,
  sprite: spriteUrl,
  // Names outside this face's alphabet are drawn by the browser instead.
  "font-faces": { [FONT]: fontFace(spriteUrl, LAMINATE_FONT_FILES) },
  sources: { [SOURCE]: { type: "vector", url: tiles, attribution } },
  layers: [
    { id: "ground", type: "background", paint: { "background-color": "#fff3cc" } },
    fill("built-up", "landuse", "#ffe28a", {
      filter: ofClass("commercial", "industrial", "retail"),
      paint: { "fill-opacity": 0.8 },
    }),
    fill("green", "landcover", "#4fc08d", { filter: ofClass("wood", "grass") }),
    fill("park", "landuse", "#4fc08d", { filter: ofClass("park", "cemetery") }),
    pattern("green-squiggle", "landcover", "squiggle", 0.8, {
      filter: ofClass("wood", "grass"),
      minzoom: 11,
    }),
    fill("water-shadow", "water", NAVY, { paint: { "fill-translate": [4, 4] } }),
    fill("water", "water", "#54b9e8"),
    pattern("water-zigzag", "water", "zigzag", 0.55, { minzoom: 8 }),
    line("coast", "water", INK, byZoom(5, 0.6, 11, 1.2, 14, 2)),
    line("waterway", "waterway", "#54b9e8", byZoom(9, 1, 15, 4)),
    ...road("road-minor", ["minor", "service"], "#ffffff", 1.7, 0.45, 12.5),
    ...road("road-secondary", ["secondary", "tertiary"], "#ffffff", 4, 0.8, 9.5),
    ...road("road-primary", ["trunk", "primary"], "#ffd21f", 5.5, 1),
    ...road("road-motorway", ["motorway"], "#ff7fb2", 6.5, 1.1),
    line("rail", "transportation", INK, byZoom(8, 0.8, 12, 1.6, 14, 2.4, 17, 5), {
      filter: ["all", ofClass("rail"), ABOVE_GROUND, ["!", ["has", "service"]]],
    }),
    line("rail-dash", "transportation", "#e8402a", byZoom(12, 0.6, 14, 1.3, 17, 3), {
      filter: ["all", ofClass("rail"), ABOVE_GROUND, ["!", ["has", "service"]]],
      minzoom: 11,
      paint: { "line-dasharray": [3, 3] },
    }),
    // The free tiles carry no subway below z14, so nothing is asked of them.
    line("metro", "transportation", NAVY, byZoom(14, 1.6, 17, 4), {
      filter: ofClass("transit"),
      minzoom: 14,
      paint: { "line-dasharray": [2, 1.4] },
    }),
    fill("building-shadow", "building", NAVY, {
      minzoom: 13.5,
      paint: {
        "fill-translate": byZoom(14, ["literal", [1.5, 1.5]], 17, ["literal", [6, 6]]),
      },
    }),
    fill(
      "building",
      "building",
      [
        "case",
        IS_LARGE,
        // prettier-ignore
        ["match", SWATCH, 0, "#ffd21f", 1, "#ff7fb2", 2, "#e8402a", 3, "#4aa8e0", 4, "#ff8a2a",
          5, "#ffd21f", 6, "#ff7fb2", 7, "#8f6bd1", "#4aa8e0"],
        // prettier-ignore
        ["match", SWATCH, 0, "#ffc9dc", 1, "#ffe07a", 4, "#bfe6f7", 6, "#ffcf9e", "#ffffff"],
      ],
      { minzoom: 13, paint: { "fill-outline-color": INK } },
    ),
    {
      id: "building-laminate",
      type: "fill",
      ...from("building"),
      minzoom: 13.5,
      filter: ["all", IS_LARGE, ["in", SWATCH, ["literal", [0, 3, 6, 8]]]],
      paint: { "fill-pattern": ["match", SWATCH, 0, "stripe", 6, "checker", "polka"] },
    },
    line("building-edge", "building", INK, 0.9, { filter: IS_LARGE, minzoom: 14 }),
    // Frontiers from the start, provinces only once a country fills the screen.
    ...[
      ["boundaries", ["<=", ["get", "admin_level"], 2], 0],
      [
        "boundaries-inner",
        ["all", [">", ["get", "admin_level"], 2], ["<=", ["get", "admin_level"], 6]],
        5,
      ],
    ].map(([id, filter, minzoom]) =>
      line(id, "boundary", NAVY, 1.6, {
        filter,
        minzoom,
        layout: { "line-cap": "round" },
        paint: { "line-dasharray": [1, 2] },
      }),
    ),
    placeName(
      "place-local",
      ["suburb", "quarter", "village", "neighbourhood"],
      byZoom(10, 11.5, 15, 14),
      2.4,
    ),
    placeName("place-city", ["city", "town", "country"], byZoom(4, 11, 14, 20), 3, {
      upperCase: true,
    }),
  ],
});

module.exports = { LAMINATE_FONT_FILES, laminateStyle };
