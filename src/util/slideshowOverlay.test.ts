import {
  DEFAULT_OVERLAY,
  formatClockTime,
  movePiece,
  overlayParams,
  parseOverlayParams,
  placedPieces,
  readStoredOverlay,
  type SlideshowOverlaySettings,
} from "./slideshowOverlay";

const parse = (query: string) => parseOverlayParams(new URLSearchParams(query));
const storage = (entries: Record<string, unknown>) => ({
  getItem: (key: string) => (key in entries ? JSON.stringify(entries[key]) : null),
});

describe("the overlay in an address", () => {
  it("survives the round trip", () => {
    const overlay: SlideshowOverlaySettings = {
      map: "square",
      mapPosition: "top-right",
      mapStyle: "region",
      clock: "taken",
      clockPosition: "bottom-left",
      details: "place",
      detailsPosition: "top",
      clockFont: "serif-heart",
      clockFormat: "none",
      clockSeconds: "on",
      clockNotches: "quarters",
      textFont: "pixel",
      order: "clock-details-map",
    };
    expect(parse(new URLSearchParams(overlayParams(overlay)).toString())).toEqual(overlay);
  });

  it("mentions only what the address does", () => {
    expect(parse("filter=japan")).toEqual({});
    expect(parse("map_style=line")).toEqual({ mapStyle: "line" });
  });

  it("still reads the links made when these were switches", () => {
    expect(parse("clock=1&details=on&map=yes&align=right")).toEqual({
      clock: "dial",
      details: "full",
      map: "round",
      detailsPosition: "bottom-right",
    });
    expect(parse("clock=1")).toEqual({ clock: "digital" });
    expect(parse("clock=0&map=nope&align=middle")).toEqual({ clock: "off", map: "off" });
  });

  it("ignores a place that does not exist", () => {
    expect(parse("clock_at=ceiling")).toEqual({});
  });
});

describe("moving a piece", () => {
  const all: SlideshowOverlaySettings = {
    ...DEFAULT_OVERLAY,
    map: "round",
    clock: "digital",
    details: "full",
  };

  it("puts it above, between or below the others there", () => {
    expect(movePiece(all, "clock", "bottom", 0).order).toBe("clock-map-details");
    expect(movePiece(all, "clock", "bottom", 1).order).toBe("map-clock-details");
    expect(movePiece(all, "map", "bottom", 2).order).toBe("details-clock-map");
  });

  it("minds only the pieces that share the place", () => {
    const apart = { ...all, mapPosition: "top-left" as const };
    expect(movePiece(apart, "details", "bottom", 1)).toEqual({
      detailsPosition: "bottom",
      order: "map-clock-details",
    });
    expect(movePiece(all, "details", "top-right", 0)).toEqual({
      detailsPosition: "top-right",
      order: "map-details-clock",
    });
  });

  it("carries a clock round the map with the map", () => {
    expect(placedPieces({ ...all, clock: "dial" }).map(({ piece }) => piece)).toEqual([
      "map",
      "details",
    ]);
    expect(placedPieces({ ...all, clock: "dial", map: "off" })).toHaveLength(2);
  });
});

describe("a time in figures", () => {
  const evening = new Date(2026, 0, 2, 18, 4, 7);

  it.each([
    ["colon", "18:04", "18:04:07"],
    ["space", "18 04", "18 04 07"],
    ["none", "1804", "180407"],
    ["dot", "18.04", "18.04.07"],
    ["12h", "6:04", "6:04:07"],
  ] as const)("sets %s", (format, short, long) => {
    expect(formatClockTime(evening, format, false).figures).toBe(short);
    expect(formatClockTime(evening, format, true).figures).toBe(long);
  });

  it("calls midnight twelve in the morning, and names a half only for twelve hours", () => {
    expect(formatClockTime(new Date(2026, 0, 2, 0, 5), "12h", false)).toEqual({
      figures: "12:05",
      half: "am",
    });
    expect(formatClockTime(evening, "12h", false).half).toBe("pm");
    expect(formatClockTime(evening, "colon", false).half).toBeNull();
  });
});

describe("the stored overlay", () => {
  it("starts with nothing on the photograph", () => {
    expect(readStoredOverlay(storage({}))).toEqual(DEFAULT_OVERLAY);
  });

  it("carries the old switches over", () => {
    const old = { "slideshow-showclock": true, "slideshow-showdetails": true };
    expect(
      readStoredOverlay(storage({ ...old, "slideshow-details-alignment": "left" })),
    ).toMatchObject({ clock: "digital", map: "off", details: "full", detailsPosition: "bottom" });
    expect(readStoredOverlay(storage({ ...old, "slideshow-showmap": true }))).toMatchObject({
      clock: "dial",
      map: "round",
    });
  });

  it("prefers its own record, and drops what it does not know in it", () => {
    expect(
      readStoredOverlay(
        storage({
          "slideshow-showclock": true,
          "slideshow-overlay": { clock: "sundial", details: "date" },
        }),
      ),
    ).toEqual({ ...DEFAULT_OVERLAY, details: "date" });
  });
});
