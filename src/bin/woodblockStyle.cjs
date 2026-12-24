const { composeMapStyle } = require("./composeMapStyle.cjs");

const INK = "#22283a";
const SHEET = "#f0e4c9";

const layer = (style, id) => {
  const found = style.layers.findIndex((candidate) => candidate.id === id);
  if (found < 0) throw new Error(`Woodblock expects a "${id}" layer`);
  return found;
};

/**
 * A Japanese colour print: flat colours, each from a block of its own, a deep
 * blue wiped into the sea along its shore, and one ink line round everything.
 */
const woodblockStyle = (spriteUrl) => {
  const style = composeMapStyle({
    name: "Woodblock",
    palette: {
      land: SHEET,
      water: "#7fb0bd",
      green: "#8fa877",
      built: "#ead6b4",
      road: "#fbf3de",
      roadCasing: "#8a765c",
      motorway: "#cf5a3c",
      // None of these may be as blue as the water: the finish finds the sea by
      // its colour, and would print waves on the roofs.
      building: [
        "match",
        ["%", ["round", ["coalesce", ["get", "render_height"], 0]], 7],
        1,
        "#c9785a",
        3,
        "#8a9490",
        5,
        "#dba95e",
        "#e0c69c",
      ],
      boundary: "#7a6650",
      label: INK,
      labelHalo: SHEET,
    },
    options: {
      finish: "woodblock",
      lineWidthScale: 0.8,
      minorRoad: { colour: "#fbf3de", width: 0.7 },
      rail: { colour: INK, dash: [3, 2], metro: "#3f6d86", width: 0.8 },
      coast: { colour: "#143d63", width: 16, opacity: 0.8, blur: 16 },
      bleed: { colour: "#3f6346", width: 6, blur: 6, opacity: 0.6 },
      spriteUrl,
      overlay: { id: "grain", opacity: 0.75 },
      labelStyle: { font: ["Noto Sans Bold"], letterSpacing: 0.06 },
    },
  });

  const coastAt = layer(style, "coast");
  const coast = style.layers[coastAt];
  // The graded blue belongs to the open sea, and to its side of the line.
  coast.filter = ["==", "class", "ocean"];
  coast.paint["line-offset"] = ["interpolate", ["linear"], ["zoom"], 2, 3, 12, 10];

  style.layers.splice(coastAt + 1, 0, {
    id: "key-coast",
    type: "line",
    source: coast.source,
    "source-layer": "water",
    paint: {
      "line-color": INK,
      "line-width": ["interpolate", ["linear"], ["zoom"], 2, 0.5, 12, 1.3],
      "line-opacity": 0.85,
    },
  });
  style.layers.splice(layer(style, "buildings") + 1, 0, {
    id: "key-building",
    type: "line",
    source: coast.source,
    "source-layer": "building",
    minzoom: 14,
    paint: { "line-color": INK, "line-width": 0.7, "line-opacity": 0.7 },
  });

  return style;
};

module.exports = { woodblockStyle };
