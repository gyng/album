import type { MapWorldEntry } from "../util/pageDataTypes";
import {
  filterPhotosByBounds,
  createMapSearch,
  formatMapPhotoDate,
  formatMapPhotoDateTime,
  getLegendYears,
  getPhotoDateStats,
  nextThumbnailStage,
  stylePhotosByRecency,
} from "./mapWorldViewModel";

const photo = (overrides: Partial<MapWorldEntry> = {}): MapWorldEntry => ({
  album: "test-album",
  src: { src: "/photo.jpg", width: 100, height: 100 },
  decLat: 35,
  decLng: 139,
  date: "2024-01-02T03:04:05",
  href: "/album/test-album#photo.jpg",
  ...overrides,
});

describe("mapWorldViewModel", () => {
  it("formats camera-local timestamps without timezone conversion", () => {
    expect(formatMapPhotoDate("2024-01-02T03:04:05")).toBe("2 Jan 2024");
    expect(formatMapPhotoDate("not-a-date")).toBeNull();
    expect(formatMapPhotoDateTime("2024-01-02T03:04:05")).toBe("2 Jan 2024, 03:04");
    expect(formatMapPhotoDateTime("not-a-date")).toBeNull();
  });

  it("retains the first and last dated photos when the timestamps tie", () => {
    const first = photo({ href: "first" });
    const last = photo({ href: "last" });
    const stats = getPhotoDateStats([first, photo({ date: null }), last]);
    expect(stats.oldest).toBe(first);
    expect(stats.newest).toBe(last);
    expect(stats.range).toBe(0);
  });

  it("derives recency styles without mutating the input", () => {
    const photos = [
      photo({ href: "newest", date: "2024-12-31T23:00:00" }),
      photo({ href: "undated", date: null }),
      photo({ href: "oldest", date: "2020-01-01T01:00:00" }),
    ];

    const stats = getPhotoDateStats(photos);
    const styled = stylePhotosByRecency(photos, stats);

    expect(photos.map(({ href }) => href)).toEqual(["newest", "undated", "oldest"]);
    expect(styled.map(({ href }) => href)).toEqual(["undated", "oldest", "newest"]);
    expect(styled.map(({ relative }) => relative)).toEqual([0, 0, 1]);
    expect(styled.every(({ markerColor }) => !markerColor.includes("NaN"))).toBe(true);

    expect(
      stylePhotosByRecency([photo()], {
        oldest: photo(),
        newest: photo(),
        oldestMs: Number.NaN,
        range: 1,
      })[0]?.relative,
    ).toBe(0);
  });

  it("waits for bounds before exposing markers and handles an ordinary viewport", () => {
    const photos = stylePhotosByRecency(
      [
        photo({ href: "inside", decLat: 35, decLng: 139 }),
        photo({ href: "north", decLat: 55, decLng: 139 }),
        photo({ href: "east", decLat: 35, decLng: 155 }),
        photo({ href: "no-latitude", decLat: null }),
        photo({ href: "no-longitude", decLng: null }),
      ],
      getPhotoDateStats([]),
    );

    expect(filterPhotosByBounds(photos, null)).toEqual([]);
    expect(
      filterPhotosByBounds(photos, { north: 50, south: 20, west: 120, east: 150 }).map(
        ({ href }) => href,
      ),
    ).toEqual(["inside"]);
  });

  it("keeps photos inside an antimeridian-crossing viewport", () => {
    const photos = stylePhotosByRecency(
      [
        photo({ href: "east", decLng: 175 }),
        photo({ href: "west", decLng: -175 }),
        photo({ href: "outside", decLng: 0 }),
        photo({ href: "missing", decLng: null }),
      ],
      getPhotoDateStats([]),
    );

    for (const [west, east] of [
      [170, -170],
      [170, 190],
      [-190, -170],
    ] as const) {
      expect(
        filterPhotosByBounds(photos, { north: 50, south: 20, west, east }).map(({ href }) => href),
      ).toEqual(["east", "west"]);
    }
  });

  it("uses year labels only when the collection spans distinct valid years", () => {
    expect(
      getLegendYears(
        getPhotoDateStats([
          photo({ date: "2020-01-01T00:00:00" }),
          photo({ date: "2024-01-01T00:00:00" }),
        ]),
      ),
    ).toEqual({ older: "2020", newer: "2024" });

    expect(getLegendYears(getPhotoDateStats([photo(), photo({ date: null })]))).toEqual({
      older: "Older",
      newer: "Newer",
    });
    expect(getLegendYears(getPhotoDateStats([]))).toEqual({ older: "Older", newer: "Newer" });
    expect(
      getLegendYears({ oldest: photo({ date: null }), newest: photo({ date: "not-a-date" }) }),
    ).toEqual({ older: "Older", newer: "Newer" });
  });

  it("filters map photos client-side with accent-insensitive all-term matching", () => {
    const photos = [
      photo({ href: "hong-kong" }),
      photo({ href: "japan" }),
      photo({ href: "france" }),
    ];
    const searchIndex = new Map([
      ["hong-kong", "Hong Kong cute café cat"],
      ["japan", "Kyoto temple cat"],
      ["france", "Paris café"],
    ]);

    const get = jest.spyOn(searchIndex, "get");
    const search = createMapSearch(photos, searchIndex);
    expect(search("  CAFE hong ").map(({ href }) => href)).toEqual(["hong-kong"]);
    expect(search("cat").map(({ href }) => href)).toEqual(["hong-kong", "japan"]);
    expect(search("")).toBe(photos);
    expect(get).toHaveBeenCalledTimes(photos.length);
    const external = createMapSearch(
      [photo({ href: "external" })],
      new Map([["external", "cute fuzzy animal"]]),
    );
    expect(external("fuzzy").map(({ href }) => href)).toEqual(["external"]);
    const undated = createMapSearch([photo({ album: "Undated archive", date: null })], new Map());
    expect(undated("undated archive")).toHaveLength(1);
  });
});

describe("nextThumbnailStage", () => {
  it("reveals above the reveal zoom and warms in the band below it", () => {
    expect(nextThumbnailStage(8.6, "hidden")).toBe("shown");
    expect(nextThumbnailStage(8.3, "hidden")).toBe("warming");
    expect(nextThumbnailStage(7.9, "hidden")).toBe("hidden");
  });

  it("holds the thumbnails through a wobble around the reveal zoom", () => {
    // Revealed at 8.6, a zoom that drifts back to 8.3 keeps them: without the
    // hysteresis band a pinch resting on the threshold swaps the whole marker
    // path back and forth every frame.
    expect(nextThumbnailStage(8.3, "shown")).toBe("shown");
    expect(nextThumbnailStage(8.1, "shown")).toBe("warming");
    expect(nextThumbnailStage(7.5, "shown")).toBe("hidden");
  });

  it("warms again on the way back up before revealing", () => {
    expect(nextThumbnailStage(8.2, "warming")).toBe("warming");
    expect(nextThumbnailStage(8.51, "warming")).toBe("shown");
    expect(nextThumbnailStage(8, "warming")).toBe("hidden");
  });
});
