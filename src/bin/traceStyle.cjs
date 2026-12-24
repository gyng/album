// The slideshow's maps, made to lie on a photograph.
//
// The canvas is transparent wherever a style paints nothing, which is what lets
// the picture through without blending the two. `line` and `water` have no
// ground at all; the other two bring a translucent one.

const { OPEN_FREE_MAP, ATTRIBUTION } = require("./composeMapStyle.cjs");
const { byZoom, fill, line, ofClass } = require("./styleParts.cjs");

const ROADS = ofClass("motorway", "trunk", "primary", "secondary", "tertiary", "minor");

/** Each class at its own width, plus `spread` for the shade beneath it. */
const roadWidth = (spread) => {
  const at = (motorway, primary, secondary, tertiary, minor) => [
    "match",
    ["get", "class"],
    ["motorway", "trunk"],
    motorway + spread,
    "primary",
    primary + spread,
    "secondary",
    secondary + spread,
    "tertiary",
    tertiary + spread / 2,
    minor + spread / 4,
  ];
  return byZoom(
    6,
    at(0.9, 0.5, 0.25, 0, 0),
    12,
    at(2.5, 1.9, 1.3, 0.9, 0.5),
    16,
    at(7, 5.5, 4, 3, 2),
  );
};

const SHADE = "#000000";
const LINE = "#ffffff";
const shaded = (opacity) => ({ "line-blur": 4, "line-opacity": opacity });

const WATER = "#7fb4d6";
const OVER_GROUND = { filter: ["!=", ["get", "brunnel"], "tunnel"] };

const shade = [
  line("road-shade", "transportation", SHADE, roadWidth(5), {
    filter: ROADS,
    paint: shaded(0.36),
  }),
  line("coast-shade", "water", SHADE, 6, { paint: shaded(0.32) }),
];
const coast = line("coast", "water", LINE, 1.4, { paint: { "line-opacity": 0.95 } });
const rivers = (colour, opacity) =>
  line("rivers", "waterway", colour, byZoom(8, 0.5, 14, 2.2), {
    filter: ofClass("river", "canal"),
    paint: { "line-opacity": opacity },
  });
const roads = line("roads", "transportation", LINE, roadWidth(0), {
  filter: ROADS,
  layout: { "line-cap": "round" },
  paint: { "line-opacity": 0.95 },
});
const ground = (colour) => ({
  id: "ground",
  type: "background",
  paint: { "background-color": colour },
});

const LOOKS = {
  line: [...shade, coast, rivers(LINE, 0.6), roads],
  water: [
    fill("water", "water", LINE, { ...OVER_GROUND, paint: { "fill-opacity": 0.5 } }),
    ...shade,
    coast,
    rivers(LINE, 0.6),
    roads,
  ],
  // The one with a ground: smoked, so it reads on snow as well as at night.
  glass: [
    ground("rgba(14, 20, 28, 0.62)"),
    fill("water", "water", WATER, { ...OVER_GROUND, paint: { "fill-opacity": 0.42 } }),
    rivers(WATER, 0.7),
    roads,
  ],
  // Land and sea, for the map drawn from much further out.
  region: [ground("rgba(255, 255, 255, 0.88)"), fill("water", "water", "#1b2733")],
};

const traceStyle = (look = "line") => ({
  version: 8,
  name: "Trace",
  sources: {
    openmaptiles: { type: "vector", url: OPEN_FREE_MAP.tiles, attribution: ATTRIBUTION },
  },
  layers: LOOKS[look],
});

module.exports = { traceStyle };
