// The small vocabulary the hand-written basemaps are spelt in.

const SOURCE = "openmaptiles";

const from = (layer) => ({ source: SOURCE, "source-layer": layer });
const ofClass = (...names) => ["in", ["get", "class"], ["literal", names]];
const byZoom = (...stops) => ["interpolate", ["exponential", 1.4], ["zoom"], ...stops];
/** A railway is drawn once, above ground: its tunnels belong to the metro. */
const ABOVE_GROUND = ["!=", ["get", "brunnel"], "tunnel"];
/** The tiles also carry the limits of territorial waters. */
const ON_LAND = ["!=", ["get", "maritime"], 1];
const NAME = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];

const fill = (id, layer, colour, extra = {}) => ({
  id,
  type: "fill",
  ...from(layer),
  ...extra,
  paint: { "fill-color": colour, ...extra.paint },
});

const pattern = (id, layer, name, opacity, extra = {}) => ({
  id,
  type: "fill",
  ...from(layer),
  ...extra,
  paint: { "fill-pattern": name, "fill-opacity": opacity },
});

const line = (id, layer, colour, width, extra = {}) => ({
  id,
  type: "line",
  ...from(layer),
  ...extra,
  layout: { "line-join": "round", ...extra.layout },
  paint: { "line-color": colour, "line-width": width, ...extra.paint },
});

/** Which letters each file of a web font is asked for. */
const LETTERS = {
  latin: ["U+0000-00FF", "U+2000-206F"],
  // The macrons in a romanised Japanese name are here.
  "latin-ext": ["U+0100-02BA", "U+1E00-1EFF"],
};

/** The style-spec entry for a face served beside the styles. */
const fontFace = (spriteUrl, files) =>
  Object.entries(files).map(([subset, file]) => ({
    url: spriteUrl.replace(/patterns\/sprite$/, `fonts/${file}`),
    "unicode-range": LETTERS[subset],
  }));

module.exports = {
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
};
