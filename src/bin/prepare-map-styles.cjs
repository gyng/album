// Writes the self-hosted basemap style for this deploy.
//
// The style itself is committed as a template; all this does is fill in the
// origin. MapLibre rejects a relative sprite URL outright ("must be absolute"),
// and the origin is not the same on a laptop, a preview and production — so it
// cannot be baked into the committed file.

const fs = require("node:fs");
const path = require("node:path");
const { resolveSiteOrigin } = require("./siteConfig.cjs");
const { ATTRIBUTION, OPEN_FREE_MAP, composeMapStyle, skyFor } = require("./composeMapStyle.cjs");
const { LAMINATE_FONT_FILES, laminateStyle } = require("./laminateStyle.cjs");
const { NAME } = require("./styleParts.cjs");
const { sunStyle } = require("./sunStyle.cjs");
const { SURVEY_FONT_FILES, surveyStyle } = require("./surveyStyle.cjs");
const { traceStyle } = require("./traceStyle.cjs");
const { woodblockStyle } = require("./woodblockStyle.cjs");
const { parseColour, toCssColour, tintMapStyle } = require("./tintMapStyle.cjs");
const { THEME_PALETTES } = require("./mapStylePalettes.cjs");
const { buildPatternSheet } = require("./mapPatternSprite.cjs");
const { coloursFromPaletteStrings, paletteFromColours } = require("./photoPalette.cjs");

const ORIGIN_TOKEN = "{{origin}}";

/**
 * The theme basemaps: the gallery style, wearing each theme's palette.
 *
 * Composing a basemap from a table gets the colours right and the cartography
 * approximately — the gallery style has seventy-five layers of casings, shields
 * and icons that a palette table will not reproduce. So the theme styles are
 * that style retinted, which keeps its map and changes its colours.
 *
 * @param {object} gallery the gallery style document, already parsed.
 * @returns {Array<[string, object]>} each style's file name and document.
 */
/**
 * A horizon in the theme's own colours.
 *
 * The gallery style carries no sky, so a tinted theme map tilted over a city
 * ended at a hard edge with the page behind it. Derived from the palette rather
 * than picked per theme: the sea's colour is the world's edge, and the sky
 * above it takes the *ground's* value — towards the ink would lighten the sky
 * of every dark theme, since on a dark theme the ink is the light colour.
 */
const lightened = (raw, amount) => {
  const colour = parseColour(raw);
  if (!colour) return raw;
  const towardsWhite = (channel) => channel + (1 - channel) * amount;

  return toCssColour({
    r: towardsWhite(colour.r),
    g: towardsWhite(colour.g),
    b: towardsWhite(colour.b),
  });
};

const darkened = (raw, amount) => {
  const colour = parseColour(raw);
  if (!colour) return raw;
  const kept = 1 - amount;

  return toCssColour({ r: colour.r * kept, g: colour.g * kept, b: colour.b * kept });
};

const themedSky = (palette) => {
  const water = parseColour(palette.water);
  const ground = parseColour(palette.land);
  if (!water || !ground) return null;

  const mix = (amount) =>
    toCssColour({
      r: water.r + (ground.r - water.r) * amount,
      g: water.g + (ground.g - water.g) * amount,
      b: water.b + (ground.b - water.b) * amount,
    });

  return skyFor({ sky: mix(0.75), horizon: palette.water, fog: mix(0.3), atmosphere: 0.7 });
};

/**
 * What a palette names outright, put back after the tint.
 *
 * The tint only moves a colour along the ramp from ground to ink, so every park
 * came out as more ground and every motorway as another street: darkroom had a
 * safelight red in its palette and none on its map.
 */
const withPaletteColours = (style, palette) => {
  const named = {
    Grass: ["fill-color", palette.green],
    Wood: ["fill-color", palette.green],
    Highway: ["line-color", palette.motorway],
    Building: ["fill-color", palette.building],
    "Building 3D": ["fill-extrusion-color", palette.building],
    // The names in full ink: a grey halfway to the ground was lost on it.
    "City labels": ["text-color", palette.label],
    "Town labels": ["text-color", palette.label],
    "Place labels": ["text-color", palette.label],
    "Road labels": ["text-color", palette.label],
    // Their blues and greens were taken for water and came out the colour of it.
    Station: ["text-color", palette.label],
    Park: ["text-color", palette.label],
    Healthcare: ["text-color", palette.label],
    "Other POI": ["text-color", palette.label],
    // A motorway is the same road underground: left to the tint it came apart
    // at each tunnel.
    Tunnel: [
      "line-color",
      palette.motorway && [
        "match",
        ["get", "class"],
        "motorway",
        palette.motorway,
        palette.road ?? palette.land,
      ],
    ],
  };

  return {
    ...style,
    layers: style.layers.map((layer) => {
      const [property, colour] = named[layer.id] ?? [];
      // The sprite keeps its own colours whatever the theme, so its icons are
      // turned down where the ground is no longer the one they were drawn for.
      const icon = layer.paint?.["icon-opacity"];
      const quiet = layer["source-layer"] === "poi" && typeof icon === "number";
      if (!colour && !quiet) return layer;

      return {
        ...layer,
        paint: {
          ...layer.paint,
          ...(colour ? { [property]: colour } : {}),
          ...(quiet ? { "icon-opacity": icon * 0.65 } : {}),
        },
      };
    }),
  };
};

const themedStyles = (gallery) =>
  Object.entries(THEME_PALETTES).map(
    /** @returns {[string, object]} */
    ([theme, palette]) => {
      // The metro goes on after the tint, in the theme's own ink: tinting a
      // fixed colour pulled it towards the ground, and on ember it came out
      // dark brown on dark brown. Ink contrasts with the ground by
      // construction — that is what makes it the ink.
      const tinted = withTransit(
        withPaletteColours(tintMapStyle(gallery, palette, `Theme (${theme})`), palette),
        {
          colour: palette.label,
          opacity: 0.55,
        },
      );
      const sky = themedSky(palette);
      return [`theme-${theme}`, sky ? { ...tinted, sky } : tinted];
    },
  );

/**
 * The basemaps this site composes rather than copies.
 *
 * Not about colour — the themes cover that — but about what a map can be made
 * of: light, printed ink, cut card, a phosphor tube, or a sphere.
 *
 * @param {string} spriteUrl absolute URL of the generated pattern sprite.
 * @returns {Array<[string, object]>} each style's file name and document.
 */
const composedStyles = (spriteUrl) => {
  /** @type {Array<[string, object]>} */
  const styles = [];

  const provided = {
    spriteUrl,
    tiles: OPEN_FREE_MAP.tiles,
    glyphs: OPEN_FREE_MAP.fonts,
    attribution: ATTRIBUTION,
  };
  styles.push(["laminate", laminateStyle(provided)]);
  styles.push(["survey", surveyStyle(provided)]);
  styles.push(["sun", sunStyle(provided)]);

  styles.push([
    "minimal",
    composeMapStyle({
      name: "Minimal",
      palette: { ...THEME_PALETTES.light, building: "#efede7" },
      options: {
        labels: false,
        buildings: true,
        landcover: false,
        roads: "major",
        // Even the bare map carries the railway, from the zoom where a reader
        // is looking at a city rather than at the world.
        rail: { colour: "#c6c6c1", metro: "#a9adbe", width: 0.9, minzoom: 10 },
      },
    }),
  ]);

  styles.push([
    "sketch",
    composeMapStyle({
      name: "Sketch",
      palette: {
        land: "#f4efe2",
        water: "#6c7f8c",
        green: "#e4e7d2",
        built: "#eae4d5",
        road: "#7d7362",
        roadCasing: "#ddd5c2",
        motorway: "#7d6a4a",
        building: "#8d8375",
        boundary: "#9a8f7c",
        label: "#453c2e",
        labelHalo: "#f4efe2",
      },
      options: {
        finish: "sketch",
        outlineOnly: true,
        roads: "all",
        lineWidthScale: 0.75,
        // The streets a hand would not press as hard on — and would draw with
        // a finer nib. At the same weight as a high street they were the
        // clutter, whatever colour they were.
        minorRoad: {
          colour: "#a99e88",
          width: 0.45,
          opacity: [
            [11, 0.18],
            [14, 0.5],
            [16, 0.85],
          ],
        },
        spriteUrl,
        // The tooth of the paper it is drawn on, and a coastline pressed
        // harder than the rest — which is how anybody draws a coast.
        overlay: { id: "grain", opacity: 0.55 },
        // Shaded with the side of the pencil, which is how a sheet with no
        // colour on it says which side of the coast is wet.
        hatching: {
          water: { id: "hatch", opacity: 0.45 },
          green: { id: "dot-fine", opacity: 0.35 },
        },
        // Ruled with ties, the way a railway is drawn by hand; the metro is the
        // finer dotted line.
        rail: {
          colour: "#6b6250",
          dash: [3, 2],
          metro: "#8a7f6a",
          metroDash: [1, 1.6],
          width: 0.9,
        },
        coast: { colour: "#4a4133", width: 1.5, opacity: 0.85 },
        labelStyle: { letterSpacing: 0.08 },
      },
    }),
  ]);

  // Night drive. The roads are the only lit thing: a wide blurred copy under a
  // thin bright core, which is how a light reads on a photograph. Everything
  // else recedes to nearly black so the photo pins are the signage.
  // Cyanotype: a plan of the place rather than a picture of it. Linework only,
  // white on blue, ruled like the paper a draughtsman works on.
  styles.push([
    "blueprint",
    composeMapStyle({
      name: "Blueprint",
      palette: {
        land: "#0d2b4d",
        water: "#0a2038",
        green: "#123457",
        built: "#102f52",
        road: "#a9cbee",
        roadCasing: "#0d2b4d",
        motorway: "#ffffff",
        building: "#5f96c4",
        boundary: "#9dc6ea",
        label: "#e6f2ff",
        labelHalo: "#0d2b4d",
      },
      options: {
        outlineOnly: true,
        roads: "all",
        lineWidthScale: 0.7,
        minorRoad: { colour: "#3f77a6", width: 0.6 },
        rail: {
          colour: "#f2f8ff",
          dash: [4, 2],
          metro: "#9dc6ea",
          metroDash: [1, 1.6],
          width: 0.9,
        },
        coast: { colour: "#dbeaff", width: 1.8, opacity: 0.9 },
        spriteUrl,
        // The ruled paper, and only from the zoom where its cells are cells
        // rather than a wash.
        overlay: { id: "grid", opacity: 0.5 },
        labelStyle: { font: ["Noto Sans Bold"], transform: "uppercase", letterSpacing: 0.16 },
      },
    }),
  ]);

  // The slideshow's own, for lying on a photograph. Not basemaps anybody picks.
  styles.push(["trace", traceStyle()]);
  for (const look of ["water", "glass", "region"]) {
    styles.push([`trace-${look}`, traceStyle(look)]);
  }

  // A wash, composed rather than transplanted.
  //
  // The old watercolour basemap was a copied document whose whole look came from
  // a raster texture tileset this fork does not have. What arrived was a flat
  // cream blob at city zoom and a muddy pink one in the middle of Osaka, with no
  // road hierarchy left to read. So it is built here now, from the things a wash
  // actually is: pale washed ground, a sea that pools darker at the coast, the
  // streets left as unpainted paper, and the tooth of the sheet over all of it.
  styles.push([
    "watercolour",
    composeMapStyle({
      name: "Watercolour",
      palette: {
        land: "#fbf6ea",
        // Pigment settles in the middle of a wet area and dries lighter at the
        // edges, so the sea is a real colour rather than a pale tint.
        water: "#8fbdd3",
        green: "#b4cf98",
        built: "#f6e4d6",
        // A watercolourist does not paint roads: they leave the paper.
        road: "#fefcf5",
        // The casing carries the street, since the street itself is the paper:
        // at a wash's contrast the grid vanished entirely at z15.
        roadCasing: "#e0cfb4",
        motorway: "#f0b98a",
        // Loaded and let down again from the same few pans, building to building.
        building: [
          "match",
          ["%", ["round", ["coalesce", ["get", "render_height"], 0]], 5],
          0,
          "#ecc7b0",
          1,
          "#e8d29c",
          2,
          "#dfb8b4",
          3,
          "#c9cfd8",
          "#ead9c0",
        ],
        boundary: "#b9a98d",
        label: "#5a4a35",
        labelHalo: "#fbf6ea",
      },
      options: {
        finish: "watercolour",
        roads: "all",
        lineWidthScale: 1.05,
        minorRoad: {
          colour: "#fffdf7",
          width: 0.7,
          opacity: [
            [11, 0.35],
            [14, 0.7],
            [16, 0.95],
          ],
        },
        rail: { colour: "#b0a288", dash: [3, 2], metro: "#9aa7b4", width: 0.6 },
        // The wet edge, and the bleed that makes it one.
        coast: { colour: "#4f8fb0", width: 4, opacity: 0.7, blur: 4 },
        bleed: { colour: "#86ac6a", width: 5, blur: 5, opacity: 0.55 },
        // Paint bleeding out from under the streets, widest and faintest first,
        // so a city reads as painted around its roads rather than drawn on.
        glow: [
          { colour: "#f0d3bd", blur: 8, opacity: 0.4, width: 2.2, roads: "major" },
          { colour: "#efe4cd", blur: 3, opacity: 0.45, width: 1 },
        ],
        spriteUrl,
        // The tooth of the paper, and pigment granulating into it.
        overlay: { id: "grain", opacity: 0.4 },
        labelStyle: { letterSpacing: 0.06 },
      },
    }),
  ]);

  styles.push(["woodblock", woodblockStyle(spriteUrl)]);

  // A pressed sheet: paper, a herbarium's greens, and the specimen laid on it.
  styles.push([
    "herbarium",
    composeMapStyle({
      name: "Herbarium",
      palette: {
        land: "#efe7d2",
        water: "#b9c9bd",
        // The specimen: the only thing on the sheet allowed real colour.
        green: "#8ba56d",
        built: "#e6dcc3",
        road: "#f7f2e4",
        roadCasing: "#cfc3a6",
        motorway: "#d8c9a0",
        building: "#d3c5a2",
        boundary: "#a89a7c",
        label: "#4c4a33",
        labelHalo: "#efe7d2",
      },
      options: {
        roads: "all",
        lineWidthScale: 0.9,
        minorRoad: {
          colour: "#f3ecda",
          width: 0.7,
          opacity: [
            [12, 0],
            [14, 0.8],
          ],
        },
        rail: { colour: "#8a7f62", dash: [3, 2], metro: "#a1957a", width: 0.85 },
        coast: { colour: "#7f9384", width: 1.1, opacity: 0.75 },
        spriteUrl,
        // The tooth of the mounting paper, and the plant pressed into it.
        overlay: { id: "grain", opacity: 0.5 },
        bleed: { colour: "#6f8a55", width: 1.2, blur: 0.6, opacity: 0.6 },
        labelStyle: { letterSpacing: 0.1 },
      },
    }),
  ]);

  styles.push([
    "neon",
    composeMapStyle({
      name: "Neon",
      palette: {
        land: "#05060b",
        water: "#04070f",
        // Not black: a park at night is a hole in the light, and a hole has to
        // be a colour to read as one.
        green: "#0a0f1a",
        built: "#0a0b14",
        road: "#7df9ff",
        roadCasing: "#0b1020",
        motorway: "#ff4ecd",
        building: "#141a33",
        boundary: "#1d2b45",
        label: "#c9efff",
        labelHalo: "#020306",
      },
      options: {
        finish: "neon",
        traffic: true,
        landcover: false,
        // Every road, not only the big ones: a night drive is the whole grid
        // lit, and "major" left a city as five streets in the dark.
        roads: "all",
        lineWidthScale: 0.55,
        // Three passes: a wide wash of city light, a tighter halo, then the
        // filament the roads layer draws on top. One pass was a smudge.
        glow: [
          { colour: "#0a3b7a", blur: 26, opacity: 0.5, width: 5, roads: "major" },
          { colour: "#00b7ff", blur: 11, opacity: 0.4, width: 1.6 },
          { colour: "#9ffcff", blur: 3, opacity: 0.3, width: 0.6 },
        ],
        // The small streets are lit, but they are not the arterials.
        minorRoad: { colour: "#1f5f78", width: 0.7 },
        // A metro line is a lit line too, and a different colour of light from
        // the traffic — which is what makes it readable as another network.
        rail: {
          colour: "#c56bff",
          metro: "#ffd166",
          width: 1.1,
          glow: { colour: "#8b2bff", blur: 10, opacity: 0.45, width: 4 },
        },
        // The light comes off the buildings, so they stand up once a reader is
        // close enough to see one.
        extrusion: { colour: "#1b2447", opacity: 0.9, minzoom: 14 },
        sky: { sky: "#01020a", horizon: "#5b2a7a", fog: "#04070f", atmosphere: 0.7 },
        // The one thing a night map has to have from orbit: an edge where the
        // land stops. Without it the world view was black with country names
        // floating on it.
        coast: { colour: "#1d4f6b", width: 1.6, opacity: 0.95 },
      },
    }),
  ]);

  // A printed map, 1974: two inks, a dot screen for tone, and grain over the
  // whole sheet. The screen is what makes it a print rather than a palette —
  // areas are shaded by dot size, the way an offset press shades them.
  styles.push([
    "halftone",
    composeMapStyle({
      name: "Halftone",
      palette: {
        land: "#f2e4c4",
        water: "#9fc0c4",
        green: "#c8cf9c",
        built: "#e6d3ad",
        road: "#fdf6e6",
        roadCasing: "#b6906a",
        motorway: "#e2894f",
        building: "#d9c199",
        boundary: "#a8794f",
        label: "#5a3a20",
        labelHalo: "#f2e4c4cc",
      },
      options: {
        finish: "halftone",
        roads: "all",
        // The plate's key line: a printed map's coast is drawn, not merely
        // where one fill stops and another starts.
        coast: { colour: "#6d4a2f", width: 1.2, opacity: 0.65 },
        labelStyle: { font: ["Noto Sans Bold"], letterSpacing: 0.08 },
        minorRoad: "#e8dcc0",
        rail: {
          colour: "#5a3a20",
          dash: [3, 2],
          metro: "#8c5a2b",
          metroDash: [1, 1.6],
          width: 0.9,
        },
        spriteUrl,
        overlay: { id: "grain", opacity: 0.6 },
      },
    }),
  ]);

  // Cut card. Every fill drops a shadow two pixels down and right, so the map
  // stacks: water under land, buildings above both, and the paper grain over
  // all of it holds the whole thing together as one sheet.
  styles.push([
    "paper",
    composeMapStyle({
      name: "Paper",
      palette: {
        land: "#f6f1e4",
        water: "#bcd3d8",
        green: "#cfdcb8",
        built: "#ece2cf",
        road: "#fffdf7",
        roadCasing: "#ded2b8",
        motorway: "#f0d2a0",
        building: "#e7dcc4",
        boundary: "#c0b193",
        label: "#4b4030",
        labelHalo: "#f6f1e4cc",
      },
      options: {
        roads: "all",
        shadow: 3,
        // The cut edge of the water, which is what makes the sheet read as a
        // sheet rather than as a fill.
        coast: { colour: "#8fa8b3", width: 1, opacity: 0.7 },
        minorRoad: "#efe7d6",
        rail: { colour: "#9b8f77", dash: [3, 2], metro: "#b0a58c", width: 0.9 },
        spriteUrl,
        overlay: { id: "grain", opacity: 0.35 },
      },
    }),
  ]);

  // A tube, not a map. Linework only, in phosphor, with scanlines over
  // everything — the one style where drawing no fills is the whole point.
  styles.push([
    "crt",
    composeMapStyle({
      name: "CRT",
      palette: {
        land: "#020604",
        water: "#12c47a",
        green: "#12c47a",
        built: "#12c47a",
        road: "#1fd987",
        roadCasing: "#12c47a",
        motorway: "#7bf06a",
        building: "#0b6b48",
        boundary: "#12c47a",
        label: "#9dffcd",
        labelHalo: "#020604",
      },
      options: {
        finish: "crt",
        outlineOnly: true,
        roads: "all",
        lineWidthScale: 0.7,
        // A tube draws its beam brightest where the signal is strongest. Every
        // lane at full phosphor made a city a solid green field.
        minorRoad: { colour: "#0a5539", width: 0.7 },
        // A terminal's type: the glyph server has no monospace, so the reading
        // comes from weight, spacing and case instead.
        labelStyle: { font: ["Noto Sans Bold"], transform: "uppercase", letterSpacing: 0.14 },
        coast: { colour: "#2bffa6", width: 1.4, opacity: 0.85 },
        // The network a terminal would actually be showing you.
        rail: {
          colour: "#7bf06a",
          dash: [4, 2],
          metro: "#2bffa6",
          metroDash: [1, 1.6],
          width: 0.9,
          glow: { colour: "#0b7a4f", blur: 8, opacity: 0.4, width: 3 },
        },
        spriteUrl,
        // Phosphor blooms: a tube's lines are never as sharp as their signal.
        glow: [
          { colour: "#0b7a4f", blur: 18, opacity: 0.45, width: 3, roads: "major" },
          { colour: "#1fd987", blur: 4, opacity: 0.3, width: 0.7 },
        ],
        overlay: { id: "scanline-soft", opacity: 0.6 },
      },
    }),
  ]);

  // The world as a world. Nothing is drawn that a globe cannot carry at the
  // zoom you look at a globe from: ground, water, coast and the biggest names.
  styles.push([
    "globe",
    composeMapStyle({
      name: "Globe",
      palette: {
        ...THEME_PALETTES.dark,
        land: "#3b4d5e",
        water: "#050d16",
        road: "#4a5c6e",
        roadCasing: "#22303c",
        motorway: "#6b7f92",
        boundary: "#44586b",
        label: "#dbe8f4",
        labelHalo: "#060f1acc",
      },
      options: {
        projection: "globe",
        // Drawn for the world it opens on, and still a map if a reader keeps
        // going: from orbit these add nothing, and up close their absence was
        // an empty screen.
        landcover: true,
        buildings: true,
        roads: "all",
        lineWidthScale: 0.6,
        minorRoad: "#2c3a47",
        rail: { colour: "#5c7085", metro: "#7d93a8", width: 0.8, minzoom: 9 },
        coast: { colour: "#6f93b5", width: 1.1, opacity: 0.75 },
        labelStyle: { letterSpacing: 0.06 },
        sky: { sky: "#03070d", horizon: "#2f6ea8", atmosphere: 0.85 },
      },
    }),
  ]);

  return styles;
};

/**
 * The palette of the photographs themselves, out of the search database.
 *
 * Best-effort by construction: a fork with no index yet, and the E2E build with
 * its fixture databases, both get null and the basemap keeps a default palette
 * rather than the build failing over a colour scheme.
 */
/* istanbul ignore next -- disk and SQLite; paletteFromColours is what is tested */
const photographPalette = (log) => {
  const dbPath = path.join(__dirname, "..", "public", "search.sqlite");
  if (!fs.existsSync(dbPath)) return null;

  try {
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db
      .prepare("SELECT colors FROM images WHERE colors IS NOT NULL")
      .all()
      .map((row) => row.colors);
    db.close();
    return paletteFromColours(coloursFromPaletteStrings(rows));
  } catch (error) {
    log(`Could not read photograph colours (${error.message}); using the default palette.`);
    return null;
  }
};

/**
 * Quietens the gallery style's own chrome: names, shields and points of interest.
 *
 * A Tokyo ward is `place=city` in the data, so 港区 came off the "City labels"
 * layer: Noto Sans **Bold**, 24px at z12 and 32px at z16, at a quarter
 * lightness — the loudest thing on a map whose subject is the photographs
 * pinned to it. The town layer was worse in one respect: its colour ramps to
 * *pure black* from z12 up. Both are now grey, at regular weight, on a ramp
 * this file states.
 *
 * Sizes are replaced rather than scaled because the provider's are `interpolate`
 * expressions over zoom with `case`/`match` inside them, and the spec forbids
 * wrapping a zoom expression in arithmetic — a zoom expression may only be the
 * top-level one. Each layer keeps every name it had; only its weight changes,
 * and the themed and photograph tints inherit that, being this document
 * recoloured.
 */
/**
 * Layers dropped outright rather than quietened.
 *
 * A motorway shield is a road sign, and this map's subject is the photographs
 * pinned to it. They were also near-black at 10px, and in Tokyo they render the
 * raw OSM `ref` — "C1;409", two route numbers and the semicolon between them,
 * which is not a sign anybody has ever seen. The junction refs at z16 are the
 * same idea one zoom later.
 */
const DROPPED_LABEL_LAYERS = new Set(["Highway shield", "Highway shield (US)", "Highway junction"]);

const SUBDUED_LABELS = {
  // Wards and cities. Bold at 24px was the problem, not the colour alone.
  "City labels": {
    colour: "hsl(0,0%,45%)",
    opacity: 0.85,
    font: ["Noto Sans Regular"],
    size: ["interpolate", ["linear"], ["zoom"], 4, 11, 8, 13, 12, 15, 16, 17],
  },
  // Towns, which the provider takes to pure black.
  "Town labels": {
    colour: "hsl(0,0%,48%)",
    opacity: 0.85,
    size: ["interpolate", ["linear"], ["zoom"], 6, 10, 9, 11, 16, 14],
  },
  // Suburbs, quarters and villages: the layer under the wards.
  "Place labels": {
    colour: "hsl(0,0%,48%)",
    opacity: 0.72,
    size: ["interpolate", ["linear"], ["zoom"], 8, 10, 12, 11, 16, 12.5],
  },
  // Street names, which were the same near-black as the shields. Their sizing
  // was never the problem, so it is left alone.
  "Road labels": { colour: "hsl(0,0%,45%)", opacity: 0.9 },

  // The points of interest, which arrive at full saturation from z13: a blue
  // station, a green park, a red clinic. Red is the photograph pins' own colour
  // and blue was the brightest thing on a Tokyo street view once the Metro line
  // was drawn under it. Each keeps its hue — that is how a reader tells a park
  // from a station — with the saturation taken out of it, and the icons stay
  // legible at a lower opacity, since the icon is what carries the meaning.
  Station: { colour: "hsl(215,30%,52%)", opacity: 0.9, iconOpacity: 0.65 },
  Airport: { colour: "hsl(215,30%,52%)", opacity: 0.9, iconOpacity: 0.7 },
  Park: { colour: "hsl(82,26%,36%)", opacity: 0.85, iconOpacity: 0.6 },
  Healthcare: { colour: "hsl(6,32%,46%)", opacity: 0.85, iconOpacity: 0.6 },
  Parking: { colour: "hsl(17,14%,46%)", opacity: 0.85, iconOpacity: 0.55 },
  // Its colour was a `match` over half a dozen classes; the icons already say
  // which is which, so one muted ink does for all of them.
  "Other POI": { colour: "hsl(215,14%,48%)", opacity: 0.85, iconOpacity: 0.6 },
};

/** Puts the reader's language first wherever a layer writes a name. */
const inEnglish = (value) => {
  if (!Array.isArray(value)) return value;
  if (value[0] === "get" && value[1] === "name") return NAME;

  return value.map(inEnglish);
};

/** Repairs to the copied document that have nothing to do with how loud it is. */
const REPAIRS = {
  // It drew every limit down to the city block, so Tokyo was a net of dashes.
  "Other border": {
    filter: ["all", [">=", "admin_level", 3], ["<=", "admin_level", 6], ["==", "maritime", 0]],
  },
  // A place without a subclass asked for an icon named null, and said so on the
  // console for each tile. Held back a little, too: at z13 a district is still
  // streets, and a hundred cafés were all there was to see of it.
  "Other POI": { minzoom: 15 },
};

const withSafeIcon = (layout) =>
  layout?.["icon-image"]?.[0] === "coalesce"
    ? {
        ...layout,
        "icon-image": [
          "coalesce",
          ["image", ["to-string", ["get", "subclass"]]],
          ["image", ["to-string", ["get", "class"]]],
          ["image", "dot"],
        ],
      }
    : layout;

const quietenGalleryChrome = (style) => ({
  ...style,
  layers: style.layers
    .filter((layer) => !DROPPED_LABEL_LAYERS.has(layer.id))
    .map((layer) =>
      layer.layout?.["text-field"]
        ? {
            ...layer,
            ...REPAIRS[layer.id],
            layout: withSafeIcon({
              ...layer.layout,
              "text-field": inEnglish(layer.layout["text-field"]),
            }),
          }
        : { ...layer, ...REPAIRS[layer.id] },
    )
    .map((layer) => {
      const subdued = SUBDUED_LABELS[layer.id];
      if (!subdued) return layer;

      return {
        ...layer,
        layout: {
          ...layer.layout,
          ...(subdued.size ? { "text-size": subdued.size } : {}),
          ...(subdued.font ? { "text-font": subdued.font } : {}),
        },
        paint: {
          ...layer.paint,
          "text-color": subdued.colour,
          "text-opacity": subdued.opacity,
          ...(subdued.iconOpacity === undefined ? {} : { "icon-opacity": subdued.iconOpacity }),
        },
      };
    }),
});

/**
 * The metro, which the copied cartography does not draw at all.
 *
 * The gallery style has heavy rail, light rail and trams, and no subways: its
 * "Minor rail" layer filters on `subclass`, so `class=transit, subclass=subway`
 * is in the tiles and on no layer. In Tokyo that is most of the network, and in
 * Singapore all of it — the two cities most of these photographs are from.
 *
 * Inserted under the first symbol layer so the names still read over it, and
 * before the theme tints run, so a themed basemap gets it in its own colours.
 */
const TRANSIT_LAYER_ID = "Metro";

const withTransit = (style, { colour, dash = [3, 2], opacity = 0.9 } = {}) => {
  if (style.layers.some((layer) => layer.id === TRANSIT_LAYER_ID)) return style;

  const layer = {
    id: TRANSIT_LAYER_ID,
    type: "line",
    source: "openmaptiles",
    "source-layer": "transportation",
    filter: ["==", "class", "transit"],
    layout: { "line-cap": "round" },
    paint: {
      "line-color": colour,
      "line-dasharray": dash,
      // Nothing below z14 to draw: the subways are not in the tiles until then.
      "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1, 16, 2.8, 18, 4.4],
      "line-opacity": opacity,
    },
  };

  const firstSymbol = style.layers.findIndex((existing) => existing.type === "symbol");
  const at = firstSymbol === -1 ? style.layers.length : firstSymbol;
  return { ...style, layers: [...style.layers.slice(0, at), layer, ...style.layers.slice(at)] };
};

/** Replaces every origin token; returns the document untouched when there is none. */
const applyOrigin = (template, origin) => template.split(ORIGIN_TOKEN).join(origin);

/**
 * Writes the pattern sprite the printed styles draw their ink from.
 *
 * MapLibre wants a PNG and an index beside it, and refuses a relative sprite
 * URL, so this returns the absolute one the styles are given.
 */
/* istanbul ignore next -- disk and an encoder; the sheet itself is tested */
const writePatternSprite = async (dir, origin) => {
  const sheet = buildPatternSheet();
  const target = path.join(dir, "patterns");
  fs.mkdirSync(target, { recursive: true });

  const sharp = require("sharp");
  const image = await sharp(Buffer.from(sheet.pixels.buffer), {
    raw: { width: sheet.width, height: sheet.height, channels: 4 },
  })
    .png()
    .toBuffer();

  // A dense screen asks for the @2x sheet and has no fallback: without one, every
  // patterned map loses its patterns on a phone or a tablet. It is the same
  // sheet, since each pattern's index entry states its own density.
  for (const name of ["sprite", "sprite@2x"]) {
    fs.writeFileSync(path.join(target, `${name}.json`), `${JSON.stringify(sheet.index)}\n`);
    fs.writeFileSync(path.join(target, `${name}.png`), image);
  }

  return `${origin}/map-styles/patterns/sprite`;
};

/* istanbul ignore next -- disk; applyOrigin is what is tested */
const run = async (log = console.log, env = process.env) => {
  const dir = path.join(__dirname, "..", "public", "map-styles");
  if (!fs.existsSync(dir)) {
    log("No self-hosted map styles; nothing to prepare.");
    return [];
  }

  const origin = resolveSiteOrigin(env);

  // The theme basemaps are the gallery style retinted. They are generated, not
  // committed, so the origin is filled in here rather than by leaving twelve
  // more templates on disk.
  // No metro on this one: each style that comes off it adds its own, after its
  // own tint, so the line does not get pulled into the ground colour.
  const gallery = quietenGalleryChrome(
    JSON.parse(fs.readFileSync(path.join(dir, "gallery.template.json"), "utf8")),
  );
  for (const [name, style] of themedStyles(gallery)) {
    fs.writeFileSync(
      path.join(dir, `${name}.json`),
      `${applyOrigin(JSON.stringify(style), origin)}\n`,
    );
  }

  // The basemap that wears the colours of the photographs on it. Falls back to
  // the paper palette, so the style always exists and the picker never offers a
  // choice that 404s.
  const photographs = photographPalette(log);
  const found = photographs ?? { land: "#f4efe2", water: "#cfdfe0", label: "#4a4030" };
  // Their commonest colour is a mid-tone, which is no ground to write on: let
  // down with white it keeps its hue and gives the names and streets some room.
  const photoPalette = {
    ...found,
    land: lightened(found.land, 0.5),
    water: lightened(found.water, 0.25),
    building: found.land,
    motorway: darkened(found.land, 0.2),
  };
  const photoSky = themedSky(photoPalette);
  fs.writeFileSync(
    path.join(dir, "photos.json"),
    `${applyOrigin(
      JSON.stringify({
        ...withTransit(
          withPaletteColours(
            tintMapStyle(gallery, photoPalette, "From the photographs"),
            photoPalette,
          ),
          {
            colour: photoPalette.label,
            opacity: 0.55,
          },
        ),
        ...(photoSky ? { sky: photoSky } : {}),
      }),
      origin,
    )}\n`,
  );
  if (photographs) {
    log(
      `Photograph palette: ground ${photographs.land}, water ${photographs.water}, ink ${photographs.label}`,
    );
  }

  const spriteUrl = await writePatternSprite(dir, origin);

  const fonts = path.join(dir, "fonts");
  fs.mkdirSync(fonts, { recursive: true });
  /** @type {Array<[string, string, Record<string, string>]>} */
  const faces = [
    ["archivo-black", "normal", LAMINATE_FONT_FILES],
    ["old-standard-tt", "normal", SURVEY_FONT_FILES["Old Standard"]],
    ["old-standard-tt", "italic", SURVEY_FONT_FILES["Old Standard Italic"]],
  ];
  for (const [face, style, files] of faces) {
    for (const [subset, file] of Object.entries(files)) {
      fs.copyFileSync(
        require.resolve(`@fontsource/${face}/files/${face}-${subset}-400-${style}.woff2`),
        path.join(fonts, file),
      );
    }
  }

  // Composed styles have no template to fill in: they are built from a palette
  // here, so a basemap is a table entry rather than a committed document.
  for (const [name, style] of composedStyles(spriteUrl)) {
    fs.writeFileSync(path.join(dir, `${name}.json`), `${JSON.stringify(style)}\n`);
  }

  const templates = fs.readdirSync(dir).filter((name) => name.endsWith(".template.json"));

  const written = templates.map((template) => {
    const output = template.replace(".template.json", ".json");
    const filled = applyOrigin(fs.readFileSync(path.join(dir, template), "utf8"), origin);
    let document = filled;
    if (template === "gallery.template.json") {
      document = `${JSON.stringify(
        withTransit(quietenGalleryChrome(JSON.parse(filled)), { colour: "#8a93b5" }),
      )}\n`;
    }

    fs.writeFileSync(path.join(dir, output), document);
    return output;
  });

  const generated = [
    "photos.json",
    ...themedStyles(gallery).map(([name]) => `${name}.json`),
    ...composedStyles(spriteUrl).map(([name]) => `${name}.json`),
  ];
  log(`Wrote ${[...generated, ...written].length} map styles for ${origin}`);
  return [...generated, ...written];
};

module.exports = {
  quietenGalleryChrome,
  withPaletteColours,
  withTransit,
  applyOrigin,
  composedStyles,
  themedStyles,
  run,
};

/* istanbul ignore next -- direct CLI dispatch; run is tested through applyOrigin */
if (require.main === module) {
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
