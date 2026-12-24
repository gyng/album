// Survey 1930s: the one-inch map a walker would have carried.
//
// Drawn from two Ordnance Survey one-inch sheets, 114 (1934) and 141 (1936):
// contours in feet, main roads red and others orange, the railway chequered,
// woods stippled with trees, and names in a sloping roman.

const elevation = require("../lib/elevation.json");
const {
  ABOVE_GROUND,
  NAME,
  ON_LAND,
  SOURCE,
  byZoom,
  fill,
  fontFace,
  from,
  line,
  ofClass,
  pattern,
} = require("./styleParts.cjs");

const PAPER = "#f6ecd8";
const INK = "#3a302a";
const LETTERING = "#2b221d";
const WATER = "#cfe3e6";
const WATER_INK = "#2f7596";
const CONTOUR = "#cf6a45";

const ROMAN = "Old Standard";
const ITALIC = "Old Standard Italic";

const SURVEY_FONT_FILES = {
  [ROMAN]: { latin: "old-standard.woff2", "latin-ext": "old-standard-ext.woff2" },
  [ITALIC]: { latin: "old-standard-italic.woff2", "latin-ext": "old-standard-italic-ext.woff2" },
};

const FEET_PER_METRE = 3.28084;

/** The interval between lines, and between the heavier numbered ones, in feet. */
const CONTOUR_INTERVALS = {
  8: [1000, 2000],
  10: [500, 1000],
  11: [250, 1000],
  12: [100, 500],
  13: [50, 250],
};

/** What `adapters/maplibre/contours.ts` is asked to trace, in its own spelling. */
const CONTOUR_TILES = `${elevation.protocolId}-contour://{z}/{x}/{y}?${new URLSearchParams({
  contourLayer: "contours",
  elevationKey: "feet",
  levelKey: "numbered",
  multiplier: String(FEET_PER_METRE),
  overzoom: "1",
  thresholds: Object.entries(CONTOUR_INTERVALS)
    .map(([zoom, intervals]) => [zoom, ...intervals].join("*"))
    .join("~"),
})}`;

const RAILWAY = ["all", ofClass("rail"), ABOVE_GROUND, ["!", ["has", "service"]]];

const road = (id, classes, colour, width, minzoom = 0) => {
  const filter = ["all", ofClass(...classes), ABOVE_GROUND];

  return [
    line(
      `${id}-casing`,
      "transportation",
      INK,
      // prettier-ignore
      byZoom(5, 0, 8, width * 0.35 + 0.5, 12, width * 0.75 + 1.1, 14, width + 1.7, 17, width * 3.4 + 2),
      { filter, minzoom },
    ),
    line(
      id,
      "transportation",
      colour,
      byZoom(5, width * 0.12, 8, width * 0.35, 12, width * 0.75, 14, width, 17, width * 3.4),
      { filter, minzoom, layout: { "line-cap": "round" } },
    ),
  ];
};

const name = (id, layer, font, size, extra = {}) => ({
  id,
  type: "symbol",
  ...from(layer),
  ...(extra.filter ? { filter: extra.filter } : {}),
  ...(extra.minzoom ? { minzoom: extra.minzoom } : {}),
  layout: {
    "text-field": NAME,
    "text-font": [font],
    "text-size": size,
    "text-max-width": 7,
    ...extra.layout,
  },
  paint: {
    "text-color": extra.colour ?? LETTERING,
    "text-halo-color": extra.ground ?? PAPER,
    "text-halo-width": 1.6,
  },
});

/**
 * @param {{ spriteUrl: string, tiles: string, glyphs: string, attribution: string }} options
 * @returns {object} a complete style document.
 */
const surveyStyle = ({ spriteUrl, tiles, glyphs, attribution }) => ({
  version: 8,
  name: "Survey 1930s",
  glyphs,
  sprite: spriteUrl,
  "font-faces": Object.fromEntries(
    Object.entries(SURVEY_FONT_FILES).map(([face, files]) => [face, fontFace(spriteUrl, files)]),
  ),
  sources: {
    [SOURCE]: { type: "vector", url: tiles, attribution },
    contours: {
      type: "vector",
      tiles: [CONTOUR_TILES],
      maxzoom: 15,
      attribution: elevation.attribution,
    },
  },
  layers: [
    { id: "ground", type: "background", paint: { "background-color": PAPER } },
    fill("grass", "landcover", "#e4e5b4", {
      filter: ofClass("grass"),
      paint: { "fill-opacity": 0.55 },
    }),
    fill("wood", "landcover", "#d3da8a", {
      filter: ofClass("wood"),
      paint: { "fill-outline-color": "#8b8a55" },
    }),
    fill("park", "landuse", "#dfe3a6", {
      filter: ofClass("park", "cemetery"),
      paint: { "fill-opacity": 0.7 },
    }),
    pattern(
      "wood-trees",
      "landcover",
      "trees",
      ["interpolate", ["linear"], ["zoom"], 11.5, 0, 12.5, 1],
      { filter: ofClass("wood"), minzoom: 11.5 },
    ),
    {
      id: "contours",
      type: "line",
      source: "contours",
      "source-layer": "contours",
      paint: {
        "line-color": CONTOUR,
        "line-width": ["match", ["get", "numbered"], 1, 1.25, 0.65],
        "line-opacity": 0.85,
      },
    },
    fill("water", "water", WATER),
    line("coast", "water", "#4b9cc0", byZoom(6, 0.6, 14, 1.5)),
    line("waterway", "waterway", "#4b9cc0", byZoom(10, 0.6, 14, 1.5, 17, 3)),
    // Faint where a city would otherwise be one solid block of it.
    fill("building", "building", "#8a7a6a", {
      minzoom: 13,
      paint: {
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0.4, 15, 0.75],
        "fill-outline-color": "#5c4f44",
      },
    }),
    line("path", "transportation", INK, 0.9, {
      filter: ["all", ofClass("track", "path"), ABOVE_GROUND],
      minzoom: 13,
      paint: { "line-dasharray": [4, 3], "line-opacity": 0.8 },
    }),
    ...road("road-minor", ["minor", "service"], "#fffaf0", 2.4, 12.5),
    ...road("road-secondary", ["secondary", "tertiary"], "#eba04a", 4, 9),
    ...road("road-main", ["motorway", "trunk", "primary"], "#cc3a2b", 4.8),
    line("rail", "transportation", INK, byZoom(8, 1.2, 12, 2.6, 14, 4.4, 17, 7), {
      filter: RAILWAY,
    }),
    line("rail-chequer", "transportation", "#f8f0df", byZoom(12, 1, 14, 2.2, 17, 4), {
      filter: RAILWAY,
      minzoom: 11.5,
      paint: { "line-dasharray": [2.4, 2.4] },
    }),
    line("siding", "transportation", INK, 0.8, {
      filter: ["all", ofClass("rail"), ABOVE_GROUND, ["has", "service"]],
      minzoom: 13,
    }),
    ...[
      ["boundaries", ["all", ["<=", ["get", "admin_level"], 2], ON_LAND], 0],
      [
        "boundaries-inner",
        ["all", [">", ["get", "admin_level"], 2], ["<=", ["get", "admin_level"], 6]],
        5,
      ],
    ].map(([id, filter, minzoom]) =>
      line(id, "boundary", INK, 1.1, {
        filter,
        minzoom,
        paint: { "line-dasharray": [5, 2, 1, 2], "line-opacity": 0.6 },
      }),
    ),
    {
      id: "station",
      type: "circle",
      ...from("poi"),
      filter: ["all", ofClass("railway"), ["==", ["get", "subclass"], "station"]],
      minzoom: 12,
      paint: {
        "circle-color": "#cc3a2b",
        "circle-radius": byZoom(12, 2.6, 15, 5.5),
        "circle-stroke-color": INK,
        "circle-stroke-width": 1,
      },
    },
    {
      id: "contour-height",
      type: "symbol",
      source: "contours",
      "source-layer": "contours",
      filter: ["==", ["get", "numbered"], 1],
      minzoom: 12,
      layout: {
        "symbol-placement": "line",
        "text-field": ["to-string", ["get", "feet"]],
        "text-font": [ROMAN],
        "text-size": 12,
        "symbol-spacing": 320,
      },
      paint: { "text-color": "#a8431f", "text-halo-color": PAPER, "text-halo-width": 1.6 },
    },
    name("water-name", "water_name", ITALIC, 15, {
      colour: WATER_INK,
      ground: WATER,
      layout: { "text-letter-spacing": 0.12 },
    }),
    name("waterway-name", "waterway", ITALIC, 12.5, {
      colour: WATER_INK,
      minzoom: 12,
      layout: { "symbol-placement": "line" },
    }),
    name("peak", "mountain_peak", ITALIC, 12, {
      minzoom: 11,
      filter: ["has", "ele_ft"],
      layout: {
        // The sheet's face has no triangle, so the glyph server's supplies it.
        "text-field": [
          "format",
          "△ ",
          { "text-font": ["literal", ["Noto Sans Regular"]] },
          ["to-string", ["get", "ele_ft"]],
          {},
          "\n",
          {},
          ["coalesce", NAME, ""],
          {},
        ],
      },
    }),
    name("place-local", "place", ITALIC, byZoom(10, 12, 15, 18), {
      filter: ofClass("suburb", "quarter", "neighbourhood", "hamlet", "village"),
    }),
    name("place-city", "place", ROMAN, byZoom(6, 14, 14, 27), {
      filter: ofClass("town", "city"),
    }),
    name("place-country", "place", ROMAN, byZoom(2, 11, 6, 20), {
      filter: ofClass("country"),
      layout: { "text-field": ["upcase", NAME], "text-letter-spacing": 0.15 },
    }),
  ],
});

module.exports = { SURVEY_FONT_FILES, surveyStyle };
