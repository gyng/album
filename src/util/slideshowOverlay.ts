// What stands on a slideshow's photograph, and where. One object, because the
// pieces share the same six places and a preset or a link carries all of them.

export const MAP_SHAPES = ["off", "round", "fade", "square"] as const;
export const MAP_LOOKS = ["glass", "line", "water", "region"] as const;
export const CLOCKS = ["off", "dial", "digital", "analog", "taken"] as const;
export const DETAILS = ["off", "place", "date", "full"] as const;
/** The patterned cuts are for figures the size of the clock's: they fade at a caption's. */
export const TEXT_FONTS = ["site", "system", "geist", "serif", "pixel"] as const;
export const CLOCK_FONTS = [
  ...TEXT_FONTS,
  "serif-square",
  "serif-triangle",
  "serif-heart",
  "pixel-circle",
  "pixel-grid",
  "pixel-triangle",
  "pixel-line",
] as const;
/** The marks round a clock with hands. */
export const CLOCK_NOTCHES = ["all", "hours", "quarters", "none"] as const;
/** What stands between the hours and the minutes, or the twelve-hour clock. */
export const CLOCK_FORMATS = ["colon", "space", "none", "dot", "12h"] as const;
export const POSITIONS = [
  "top-left",
  "top",
  "top-right",
  "bottom-left",
  "bottom",
  "bottom-right",
] as const;
/** From the top down, for pieces that share a place. */
export const ORDERS = [
  "map-details-clock",
  "map-clock-details",
  "details-map-clock",
  "details-clock-map",
  "clock-map-details",
  "clock-details-map",
] as const;

export type MapShape = (typeof MAP_SHAPES)[number];
export type MapLook = (typeof MAP_LOOKS)[number];
export type ClockKind = (typeof CLOCKS)[number];
export type DetailsKind = (typeof DETAILS)[number];
export type TextFont = (typeof TEXT_FONTS)[number];
export type ClockFont = (typeof CLOCK_FONTS)[number];
export type ClockNotches = (typeof CLOCK_NOTCHES)[number];
export type ClockFormat = (typeof CLOCK_FORMATS)[number];
export type OverlayPosition = (typeof POSITIONS)[number];

export type OverlayOrder = (typeof ORDERS)[number];
export type OverlayPiece = "map" | "clock" | "details";

export type SlideshowOverlaySettings = {
  map: MapShape;
  mapPosition: OverlayPosition;
  mapStyle: MapLook;
  clock: ClockKind;
  clockPosition: OverlayPosition;
  details: DetailsKind;
  detailsPosition: OverlayPosition;
  clockFont: ClockFont;
  clockFormat: ClockFormat;
  clockSeconds: "off" | "on";
  clockNotches: ClockNotches;
  /** The details, and the dates under the clock. */
  textFont: TextFont;
  order: OverlayOrder;
};

export const DEFAULT_OVERLAY: SlideshowOverlaySettings = {
  map: "off",
  mapPosition: "bottom",
  mapStyle: "glass",
  clock: "off",
  clockPosition: "bottom",
  details: "off",
  detailsPosition: "bottom",
  clockFont: "site",
  clockFormat: "colon",
  clockSeconds: "off",
  clockNotches: "all",
  textFont: "site",
  order: "map-details-clock",
};

const FIELDS: {
  [K in keyof SlideshowOverlaySettings]: {
    param: string;
    values: readonly SlideshowOverlaySettings[K][];
    /** What a plain "on" means, from when these were switches. */
    on?: SlideshowOverlaySettings[K];
  };
} = {
  map: { param: "map", values: MAP_SHAPES, on: "round" },
  mapPosition: { param: "map_at", values: POSITIONS },
  mapStyle: { param: "map_style", values: MAP_LOOKS },
  clock: { param: "clock", values: CLOCKS, on: "digital" },
  clockPosition: { param: "clock_at", values: POSITIONS },
  details: { param: "details", values: DETAILS, on: "full" },
  detailsPosition: { param: "details_at", values: POSITIONS },
  clockFont: { param: "clock_font", values: CLOCK_FONTS },
  clockFormat: { param: "clock_format", values: CLOCK_FORMATS },
  clockSeconds: { param: "clock_seconds", values: ["off", "on"], on: "on" },
  clockNotches: { param: "clock_notches", values: CLOCK_NOTCHES },
  textFont: { param: "text_font", values: TEXT_FONTS },
  order: { param: "order", values: ORDERS },
};
const KEYS = Object.keys(FIELDS) as (keyof SlideshowOverlaySettings)[];

/** `align` was to place the details before they had a position of their own. */
const ALIGNED: Record<string, OverlayPosition> = {
  left: "bottom-left",
  center: "bottom",
  right: "bottom-right",
};

export const OVERLAY_PARAMS = [...KEYS.map((key) => FIELDS[key].param), "align"];

const ON = ["1", "true", "yes", "on"];

/** The settings an address gives; those it does not mention are absent. */
export const parseOverlayParams = (params: URLSearchParams): Partial<SlideshowOverlaySettings> => {
  const found: Record<string, string> = {};
  const aligned = ALIGNED[params.get("align") ?? ""];
  if (aligned) found["detailsPosition"] = aligned;
  for (const key of KEYS) {
    const { param, values, on } = FIELDS[key];
    const value = params.get(param)?.toLowerCase();
    if (value === undefined) continue;
    if ((values as readonly string[]).includes(value)) found[key] = value;
    else if (on) found[key] = ON.includes(value) ? on : "off";
  }
  // The old clock stood under the old map; the two are one thing now.
  const clock = params.get("clock")?.toLowerCase() ?? "";
  if (ON.includes(clock) && (found["map"] ?? "off") !== "off") found["clock"] = "dial";
  return found as Partial<SlideshowOverlaySettings>;
};

export const overlayParams = (overlay: SlideshowOverlaySettings): Record<string, string> =>
  Object.fromEntries(KEYS.map((key) => [FIELDS[key].param, overlay[key]]));

/** A stored record, with anything it lacks or misnames at its default. */
export const knownOverlay = (stored: unknown): SlideshowOverlaySettings => {
  const given = (typeof stored === "object" && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >;
  return Object.fromEntries(
    KEYS.map((key) => [
      key,
      (FIELDS[key].values as readonly unknown[]).includes(given[key])
        ? given[key]
        : DEFAULT_OVERLAY[key],
    ]),
  ) as SlideshowOverlaySettings;
};

const piecesOf = (order: OverlayOrder) => order.split("-") as OverlayPiece[];
const POSITION_OF = {
  map: "mapPosition",
  clock: "clockPosition",
  details: "detailsPosition",
} as const satisfies Record<OverlayPiece, keyof SlideshowOverlaySettings>;

/** The pieces that stand on their own, from the top down. A clock round the map is the map's. */
export const placedPieces = (
  overlay: SlideshowOverlaySettings,
): { piece: OverlayPiece; at: OverlayPosition }[] =>
  piecesOf(overlay.order)
    .filter(
      (piece) =>
        overlay[piece] !== "off" &&
        !(piece === "clock" && overlay.clock === "dial" && overlay.map !== "off"),
    )
    .map((piece) => ({ piece, at: overlay[POSITION_OF[piece]] }));

/** Puts a piece in a place, with `index` of the others there above it. */
export const movePiece = (
  overlay: SlideshowOverlaySettings,
  piece: OverlayPiece,
  at: OverlayPosition,
  index: number,
): Partial<SlideshowOverlaySettings> => {
  const there = placedPieces(overlay).filter((other) => other.at === at && other.piece !== piece);
  const order = piecesOf(overlay.order);
  if (there.length > 0) {
    order.splice(order.indexOf(piece), 1);
    const below = there[index];
    const next = below ? order.indexOf(below.piece) : order.indexOf(there.at(-1)!.piece) + 1;
    order.splice(next, 0, piece);
  }
  return { [POSITION_OF[piece]]: at, order: order.join("-") as OverlayOrder };
};

const SEPARATOR: Record<ClockFormat, string> = {
  colon: ":",
  space: " ",
  none: "",
  dot: ".",
  "12h": ":",
};

/** A time in figures, with its am or pm apart so that it can be set smaller. */
export const formatClockTime = (
  time: Date,
  format: ClockFormat,
  seconds: boolean,
): { figures: string; half: "am" | "pm" | null } => {
  const two = (value: number) => String(value).padStart(2, "0");
  const twelve = format === "12h";
  const hours = time.getHours();
  return {
    figures: [
      twelve ? String(hours % 12 || 12) : two(hours),
      two(time.getMinutes()),
      ...(seconds ? [two(time.getSeconds())] : []),
    ].join(SEPARATOR[format]),
    half: twelve ? (hours < 12 ? "am" : "pm") : null,
  };
};

export const OVERLAY_STORAGE_KEY = "slideshow-overlay";

const read = (storage: Pick<Storage, "getItem">, key: string): unknown => {
  try {
    return JSON.parse(storage.getItem(key) ?? "null");
  } catch {
    return null;
  }
};

/**
 * What is stored, or what the switches these settings replaced had stored. The
 * old alignment is left behind: it never moved anything, so a reader who had
 * chosen "left" has only ever seen the details centred.
 */
export const readStoredOverlay = (storage: Pick<Storage, "getItem">): SlideshowOverlaySettings => {
  const stored = read(storage, OVERLAY_STORAGE_KEY);
  if (stored !== null) return knownOverlay(stored);
  const map = read(storage, "slideshow-showmap") === true;
  const clock = read(storage, "slideshow-showclock") === true;
  return {
    ...DEFAULT_OVERLAY,
    map: map ? "round" : "off",
    clock: clock ? (map ? "dial" : "digital") : "off",
    details: read(storage, "slideshow-showdetails") === true ? "full" : "off",
  };
};
