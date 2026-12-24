---
description: Rules for the map port, its MapLibre adapter, and map components
globs:
  [
    "src/components/map/**",
    "src/components/MapWorld*",
    "src/components/MapPhoto*",
    "src/components/mapRoute*",
    "src/screens/map/**",
  ]
---

- The map is behind a provider-neutral port. Application components import **only** from
  `src/components/map` — `MapView`, `useMap`, `Marker`, `Popup`, `DataLayer`, and the neutral
  `LngLat` / `Bounds` / `PointFeature` / `LineFeature` types. `react-map-gl` is gone; we own the
  binding
- MapLibre lives **only** in `src/components/map/adapters/maplibre/`, and `port.ts` has no imports
  at all. `src/components/map/boundary.test.ts` enforces both directions and is deliberately not
  an allowlist — if it fails, migrate the consumer onto the port rather than exempting it
- GL style-spec never crosses the port. Describe bulk data with `DataLayer` (neutral points and
  lines, clustering, halo, dash, `lineWidthAlong`) instead of a source plus layer objects
- **Bulk markers stay on the GPU.** One `DataLayer` draws every photo in a single pass; ~1400 as
  DOM markers cost ~35.5ms per frame and every long task on the page. DOM `Marker`s are only for the
  thumbnail zooms, and there every photo in view gets one: thinning them by screen density was
  built, measured and then rejected on looks, so the per-frame marker cost at a dense pose is
  accepted (MapLibre reschedules every marker every frame — plan-003 has the numbers)
- **Nothing gates a marker's image except the bounds it mounted in.** An `IntersectionObserver`
  used to, and unloaded pictures with half of themselves still on screen: `rootMargin` expands the
  viewport, but the map container clips first. `MARKER_RENDER_PADDING_PX` therefore has to exceed
  `MARKER_PREVIEW_EXTENT_PX` — a marker's own box is just its pin, while its thumbnail hangs ~139px
  above it. Measurements are in `docs/plan-003-map-abstraction.md`
- A GPU layer has no DOM, so it has no roles, labels, keyboard focus or tap targets.
  `MapPhotoMarkers` compensates with a visually-hidden focusable list and a coarse-pointer hit
  layer whose radius degrades continuously with density. Both are load-bearing accessibility —
  keep them working
- `useMap()` returns the `MapInstance` directly (not `{ current }`), and only inside `<MapView>`
  children — use small child components for imperative map work (`MapAutoFit` is the pattern)
- Children mount as soon as the map object exists, **not** on `load`, so a failed style or dead
  tile worker degrades to controls over a blank basemap instead of deleting the whole map UI.
  e2e liveness therefore asserts `data-map-status="loaded"` and never the presence of a child —
  a canvas and children both exist while the map renders nothing
- Give `DataLayer` an explicit `order` wherever stacking matters (`LAYER_ORDER` in `MapWorld` is
  the example); without one, draw order follows mount history
- **Popups keep clear of the chrome.** The adapter measures the control rail and reads
  `--map-top-chrome` (`MapScreen` sets it to the menu's height) and hands both to MapLibre as
  padding; `popupClearance` caps them so a popup turned from one edge still fits before the other.
  Tall photos are narrowed by `--popup-photo-ratio` so the popup never scrolls on an ordinary
  screen: a few pixels of overflow made Chromium paint a blank block above it
- Popups do not take focus on open (the adapter sets `focusAfterOpen: false`), because the port
  promises a popup its opener owns
- Route overlay is SVG (screen-space), not a MapLibre layer — projected via the port's `project()`
- The basemap is a reader preference, not a constant: the curated styles and the store live in
  `util/mapStyles.ts`, `MapStyleToggle` sets it and `MapWorld` reads it through `useMapStyleName`.
  **There is no metered provider** — every style is OpenFreeMap's or a document served from
  `public/map-styles/`, so no basemap needs a credential and none can be rate-limited away. A theme
  with an obvious map of its own supplies the default; a stored choice outranks it. The picker sits in the nav beside the theme picker by choice. The pair is wider than a
  phone's nav row, so at 720px and under `Nav` renders it a second time as the last item of the
  scrolling list and hides the pinned copy — pinned, it took a band of its own and the map opened
  under three rows of chrome. Keep every option free — a keyed style would bring back a credential, a quota and its own
  attribution requirement
- **"Match theme" is a stored choice.** `AUTO_MAP_STYLE` sits in the preference like any basemap
  and is what the picker opens on; `useMapStyleChoice` binds the control, `useMapStyleName`
  resolves it through the theme. Nothing stored means the same thing — so pinning a basemap is
  reversible, which it was not when following the theme was merely an empty slot
- **Rail and metro are two layers.** `composeMapStyle`'s `rail` option draws `class=rail` and
  `class=transit` separately, over the roads, tunnels included — the Tokyo Metro is underground
  and filtering brunnels erases it. The metro's ramp starts at z14 because **the tiles have no
  subway below z14**; that was measured, not assumed. The gallery cartography draws no subways at
  all, so `withTransit` injects a Metro layer — after each tint, in that theme's ink, since
  tinting a fixed colour dragged the line into the ground
- **Watercolour is composed now.** The transplanted document's look lived in a raster texture
  tileset this fork lacks; at city zoom it was a flat blob. It is built from the palette with a
  blurred `coast` — the bleed is what makes a wash read as paint — and its template and sprite are
  deleted. It is a basemap only; the theme of that name is retired
- **Gallery's chrome is quietened in `quietenGalleryChrome`, and its shields are dropped.** A Tokyo
  ward is `place=city`, so 港区 comes off "City labels"; quietening "Place labels" alone does
  nothing for it. Shields rendered the raw OSM `ref` ("C1;409") in near-black and are gone
- **Bottom chrome clears the date panel via `--map-bottom-chrome`.** MapLibre's control containers
  and the hand-positioned recency legend both read it; the legend used not to, and ended up behind
  the histogram
- **`minorRoad` replaces the small streets' ink, it does not overpaint it.** The roads layer drops
  the minor classes whenever a style sets `minorRoad` — a quieter line over the full-weight one is
  still the full-weight one showing through. The casing keeps them on purpose
- **Laminate is written out in `bin/laminateStyle.cjs`, not composed from a palette.** Only buildings
  over 38m take a laminate; the rest stay plain, or a city is confetti. Its lettering is a web font
  through the style's `font-faces`, copied to `public/map-styles/fonts/` by the prepare step
- **The `trace` styles (group `internal`) are the slideshow's maps**: made to lie on a photograph, on a
  canvas that is transparent wherever they paint nothing (`bin/traceStyle.cjs`). `trace` and
  `trace-water` have no ground; `trace-glass` and `trace-region` bring a translucent one. Internal
  styles are excluded from `MAP_STYLE_NAMES`, so they are neither offered in the picker nor accepted
  from storage
- **Pins may take the basemap's colours.** `recencyRampFor` in `util/mapColor.ts`
  override the spectral ramp for `crt`, `neon` and `blueprint` only. The encoding is untouched:
  older stays paler, lightness carries the order, and the legend is handed the same ramp the pins
  were drawn from
- **Each basemap draws its own pin**, in `components/mapPinMarks.ts`: a ring by default, a lit tube on
  neon, a wash on watercolour. Colour stays the photograph's age. A mark is `under` passes plus one
  `body`, and nothing goes over the body: a pass is drawn for every pin before the next begins, so an
  overlay shows through wherever pins pile up. Every body reaches `PIN_REACH`, so all are as easy to
  hit. `pinMarkStyle` gives the thumbnail's DOM dot the same mark
- `mapRoute.ts` owns all route/journey logic: `RoutePoint`, `buildMapRoute`, `splitRouteByDay`
- **Elevation is the one outside host besides OpenFreeMap.** `survey` (contours) and `sun` (relief)
  read Terrain Tiles from Amazon's open-data bucket: keyless, but its operator sees which tiles a
  reader asks for. The address lives in `lib/elevation.json`; no other style may fetch it. Contours
  are traced in the browser by `maplibre-contour`, imported by the first `elevation-contour://` tile
- **The sun map is a style plus `SunLight`.** `bin/sunStyle.cjs` is the map at midday; each layer
  names its night, blue-hour, golden-hour and day values under `metadata.sun`, and the layer marked `sunCasts`
  throws the shadows. The lighting code loads on demand. Two traps: a colour that varies by feature
  makes MapLibre lay every tile out again at each step of the slider, so buildings are two layers
  with constant colours; and a wholly opaque fill is drawn before custom layers, so buildings sit at
  0.999 opacity or the shadows fall on top of them
- **Its clock is the place's.** `offsetAt` (`util/sunMoment.ts`) reads the zone of the nearest
  photograph from `zones` in the map's page data; a photograph's own offset only holds on its date.
  Selecting a photograph moves the sun to the moment it was taken. The sun button in the control
  rail is a shortcut to this basemap and goes back to the previous choice
- **Some basemaps are finished by a shader, and four of them move.** A style asks for it in
  metadata: `finish` (`neon`, `crt`, `halftone`, `watercolour`, `woodblock`, `sketch`; bodies in `finishes.ts`) and
  `traffic` on the roads light runs along. `StyleEffects` loads the code only for a style that asks, so
  every such style has to stand up as a plain map too: `Map.tsx` and a device without it show that.
  The finish is a custom layer under the names and pins, and may not move a road by more than a pixel
  or two. **Nothing that moves is drawn inside the map**: MapLibre cannot redraw one layer, so an
  animated one redraws every road at 30fps. It goes on a second canvas (`motionCanvas.ts`) between the
  map and the thumbnails, and the map draws nothing at rest. It is absent under reduced motion, and
  gives up on a device that cannot hold 15fps
- **What is overhead** comes from `util/nightSky.ts` (`astronomy-engine`, loaded on demand, no
  network). Naked-eye things only; by day it describes nightfall
- **Every made-here basemap shares one order of reading.** English names first; countries, then
  cities, with provinces only at z5–8; road classes each at their own weight (`CLASS_WEIGHT`), so a
  region is its through roads and not a mesh; no maritime limits, no railway sidings. The gallery
  document gets the same repairs in `quietenGalleryChrome`. A theme's greens, motorways, buildings
  and names are put back after the tint by `withPaletteColours`, since the tint keeps only a
  colour's place between ground and ink
- **The kinds of daylight are one list**, `LIGHTS` in `util/daylight.ts`: the bands across the world
  (`daylightLayer.ts`, worked out per pixel), the strip behind the slider and the words beside it
