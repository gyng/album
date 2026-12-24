// Sun and shadow: a map lit from where the sun is.
//
// The document is the map at midday. Each layer that changes with the light
// also names its colours at night, in the blue hour and in the golden hour under `metadata.sun`, and the
// map's `SunLight` moves between them; see `adapters/maplibre/SunLight.tsx`,
// which also casts the shadows of the layer marked `sunCasts`.

const elevation = require("../lib/elevation.json");
const {
  ABOVE_GROUND,
  NAME,
  ON_LAND,
  SOURCE,
  byZoom,
  fill,
  from,
  line,
  ofClass,
} = require("./styleParts.cjs");

const LAND = ["#1c2238", "#5b78b0", "#f3cfa0", "#f8f1e2"];
const GREEN = ["#1b2c3a", "#4a719c", "#d9bf7c", "#d5dfb2"];
const WATER = ["#0e1730", "#2f569f", "#d99a86", "#9cc7d8"];
const INK = ["#e8ddcb", "#f2ecff", "#4a3d3a", "#4a3d3a"];
const FONT = "Noto Sans Regular";

const RELIEF = (strength) => ["interpolate", ["linear"], ["zoom"], 12.5, strength, 14.2, 0];

/** Gives a layer its tones, and paints it with the last of them. */
const lit = (layer, tones) => ({
  ...layer,
  metadata: { ...layer.metadata, sun: tones },
  paint: {
    ...layer.paint,
    ...Object.fromEntries(
      Object.entries(tones).map(([property, values]) => [property, values.at(-1)]),
    ),
    // The sun is moved by hand, and a colour easing after it would lag.
    ...Object.fromEntries(
      Object.keys(tones).map((property) => [`${property}-transition`, { duration: 0 }]),
    ),
  },
});

const litFill = (id, layer, tones, extra) =>
  lit(fill(id, layer, tones.at(-1), extra), { "fill-color": tones });
const litLine = (id, layer, tones, width, extra) =>
  lit(line(id, layer, tones.at(-1), width, extra), { "line-color": tones });

/**
 * A shade under solid, which is what makes MapLibre draw these in layer order:
 * a wholly opaque fill goes down in a pass of its own before any other, and the
 * shadows would then lie over the buildings that cast them.
 */
const OVER_SHADOWS = { "fill-opacity": 0.999 };

const placeName = (id, classes, size, extra = {}) =>
  lit(
    {
      id,
      type: "symbol",
      ...from("place"),
      ...extra,
      filter: ofClass(...classes),
      layout: {
        "text-field": NAME,
        "text-font": [FONT],
        "text-size": size,
        "text-max-width": 7,
      },
      paint: { "text-halo-width": 1.5 },
    },
    { "text-color": INK, "text-halo-color": LAND },
  );

/**
 * @param {{ tiles: string, glyphs: string, attribution: string }} options
 * @returns {object} a complete style document.
 */
const sunStyle = ({ tiles, glyphs, attribution }) => ({
  version: 8,
  name: "Sun and shadow",
  glyphs,
  sources: {
    [SOURCE]: { type: "vector", url: tiles, attribution },
    elevation: {
      type: "raster-dem",
      tiles: [elevation.tiles],
      encoding: elevation.encoding,
      tileSize: 256,
      maxzoom: elevation.maxzoom,
      attribution: elevation.attribution,
    },
  },
  layers: [
    lit({ id: "ground", type: "background", paint: {} }, { "background-color": LAND }),
    litFill("green", "landcover", GREEN, {
      filter: ofClass("wood", "grass"),
      paint: { "fill-opacity": 0.8 },
    }),
    litFill("park", "landuse", GREEN, { filter: ofClass("park") }),
    lit(
      {
        id: "relief",
        type: "hillshade",
        source: "elevation",
        maxzoom: 14.2,
        paint: {
          "hillshade-method": "combined",
          "hillshade-illumination-anchor": "map",
          "hillshade-illumination-altitude": 45,
          "hillshade-shadow-color": "#4a3d6b",
        },
      },
      {
        "hillshade-highlight-color": ["#222233", "#8fb0e6", "#ffe2ad", "#fffdf4"],
        "hillshade-exaggeration": [RELIEF(0.35), RELIEF(0.5), RELIEF(0.8), RELIEF(0.6)],
      },
    ),
    litFill("water", "water", WATER),
    litLine("waterway", "waterway", WATER, byZoom(9, 0.6, 15, 3)),
    litLine(
      "road-minor",
      "transportation",
      ["#39405c", "#93abd8", "#fbe6c4", "#ffffff"],
      byZoom(11, 0.5, 14, 2.4, 17, 14),
      {
        filter: ["all", ofClass("minor", "service", "tertiary"), ABOVE_GROUND],
        minzoom: 11,
        layout: { "line-cap": "round" },
      },
    ),
    litLine(
      "road-main",
      "transportation",
      ["#8a7450", "#d8c7b4", "#fff0cf", "#ffffff"],
      byZoom(6, 0.6, 11, 1.8, 14, 5.5, 17, 26),
      {
        filter: ["all", ofClass("motorway", "trunk", "primary", "secondary"), ABOVE_GROUND],
        layout: { "line-cap": "round" },
      },
    ),
    litLine("rail", "transportation", INK, byZoom(9, 0.5, 15, 1.4), {
      filter: ["all", ofClass("rail"), ABOVE_GROUND],
      paint: { "line-opacity": 0.45 },
    }),
    lit(
      {
        ...fill("building", "building", "", { minzoom: 13.5, paint: OVER_SHADOWS }),
        metadata: { sunCasts: true },
      },
      {
        "fill-color": ["#2a3150", "#48659f", "#f0b98a", "#efe3cf"],
        "fill-outline-color": ["#4d5270", "#38538c", "#b57c62", "#cbb89c"],
      },
    ),
    // The tall ones stand in the light longest. A layer of their own rather
    // than a colour by height, which would lay every tile out again each time
    // the sun moved.
    lit(
      {
        ...fill("building-tall", "building", "", {
          minzoom: 13.5,
          filter: [">", ["coalesce", ["get", "render_height"], 0], 45],
          paint: OVER_SHADOWS,
        }),
      },
      {
        "fill-color": ["#3d4160", "#6782b8", "#ffd5a2", "#f8f0e0"],
        "fill-outline-color": ["#4d5270", "#38538c", "#b57c62", "#cbb89c"],
      },
    ),
    litLine("boundaries", "boundary", INK, 0.8, {
      filter: ["all", ["<=", ["get", "admin_level"], 2], ON_LAND],
      paint: { "line-opacity": 0.35 },
    }),
    placeName(
      "place-local",
      ["suburb", "quarter", "village", "neighbourhood"],
      byZoom(10, 11, 15, 14),
      // The first of the names, which the bands of daylight stay beneath.
      { minzoom: 10, metadata: { sunBands: true } },
    ),
    placeName("place-city", ["city", "town"], byZoom(5, 11, 14, 17), { minzoom: 4 }),
    placeName("place-country", ["country"], byZoom(2, 11, 6, 16)),
  ],
});

module.exports = { sunStyle };
