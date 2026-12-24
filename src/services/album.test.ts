/**
 * @jest-environment node
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

jest.mock("uuid", () => ({ v4: jest.fn(() => "test-uuid") }));
jest.mock("./deserialize", () => ({
  deserializeContentBlock: jest.fn(async (serialized, dirname) => ({
    ...serialized,
    blocks: serialized.blocks,
    _build: {
      slug: serialized.name,
      srcdir: dirname,
    },
  })),
}));

import { deserializeContentBlock } from "./deserialize";
import {
  ALBUMS_DIR,
  getAlbum,
  getAlbumFromName,
  getAlbumNames,
  getAlbums,
  getAlbumWithManifest,
  getAlbumWithoutManifest,
  getBlockDate,
  getImageTimestampRange,
  MANIFEST_NAME,
  MANIFEST_V2_NAME,
} from "./album";
import { Block, Content, PhotoBlock, TextBlock, VideoBlock } from "./types";

const makeContent = (blocks: Block[]): Content => ({
  name: "test",
  title: "Test Album",
  blocks,
  formatting: {},
  _build: { slug: "test", srcdir: "/test" },
});

const makePhoto = (dateStr?: string): PhotoBlock => ({
  kind: "photo",
  id: "p1",
  data: { src: "photo.jpg" },
  _build: {
    height: 100,
    width: 100,
    exif: dateStr !== undefined ? { DateTimeOriginal: dateStr } : {},
    tags: {},
    srcset: [],
  },
});

const makeText = (): TextBlock => ({
  kind: "text",
  id: "t1",
  data: { title: "Title" },
});

const makeVideo = (date?: string): VideoBlock => ({
  kind: "video",
  id: "v1",
  data: {
    type: "youtube",
    href: "https://youtube.com/watch?v=test",
    ...(date !== undefined ? { date } : {}),
  },
});

// A local clip as the build sees it once its poster prepass has run.
const makeClip = (capturedAtLocal: string): VideoBlock => ({
  kind: "video",
  id: "clip.mov",
  data: { type: "local", href: "/clip.mov" },
  _build: {
    src: "/clip.mov@1920.mp4",
    mimeType: "video/mp4",
    poster: { srcset: [{ src: "/clip.mov@800.avif", width: 800, height: 450 }] },
    capturedAtLocal,
  },
});

const mockDeserialize = jest.mocked(deserializeContentBlock);

describe("getBlockDate", () => {
  it("returns 1 for text blocks", () => {
    expect(getBlockDate(makeText())).toBe(1);
  });

  it("returns the timestamp for a photo block with a valid ISO date", () => {
    const date = "2024-06-15T12:00:00Z";
    const result = getBlockDate(makePhoto(date));
    expect(result).toBe(new Date(date).getTime());
  });

  it("returns a finite fallback timestamp for a photo block with no date", () => {
    // undefined DateTimeOriginal falls back via ?? 0 → Date.parse(0), a finite sort sentinel
    expect(Number.isFinite(getBlockDate(makePhoto(undefined)))).toBe(true);
  });

  it("returns the timestamp for a video block with a date", () => {
    const date = "2023-09-01T00:00:00Z";
    const result = getBlockDate(makeVideo(date));
    expect(result).toBe(new Date(date).getTime());
  });

  it("returns 0 for a video block with no date", () => {
    expect(getBlockDate(makeVideo(undefined))).toBe(0);
  });

  it("returns 0 (not NaN) for a video block with an unparseable date", () => {
    // Without the isNaN guard, a malformed manifest date scrambles block order.
    expect(getBlockDate(makeVideo("not-a-date"))).toBe(0);
  });

  it("returns zero for unsupported block kinds", () => {
    expect(getBlockDate({ kind: "audio" } as never)).toBe(0);
  });
});

describe("getImageTimestampRange", () => {
  it("returns [null, null] for an album with no blocks", () => {
    expect(getImageTimestampRange(makeContent([]))).toEqual([null, null]);
  });

  it("returns [null, null] when there are no photo blocks", () => {
    expect(getImageTimestampRange(makeContent([makeText(), makeVideo("2024-01-01")]))).toEqual([
      null,
      null,
    ]);
  });

  // The home card counts clips and dates its album by them; the album's own
  // title did neither, so an album of clips showed no years at all.
  it("reaches as far as the album's clips do", () => {
    expect(
      getImageTimestampRange(
        makeContent([makePhoto("2024:03:10 08:00:00"), makeClip("2025-12-01T20:15:51")]),
      ),
    ).toEqual(["2024-03-10T08:00:00", "2025-12-01T20:15:51"]);
  });

  it("returns the same timestamp for both ends when there is one photo", () => {
    const date = "2024-03-10T08:00:00Z";
    const timestamp = "2024-03-10T08:00:00";
    expect(getImageTimestampRange(makeContent([makePhoto(date)]))).toEqual([timestamp, timestamp]);
  });

  it("returns [earliest, latest] across multiple photos", () => {
    const early = "2022-01-01T00:00:00Z";
    const mid = "2023-06-15T00:00:00Z";
    const late = "2024-12-31T00:00:00Z";
    const [earliest, latest] = getImageTimestampRange(
      makeContent([makePhoto(mid), makePhoto(late), makePhoto(early)]),
    );
    expect(earliest).toBe("2022-01-01T00:00:00");
    expect(latest).toBe("2024-12-31T00:00:00");
  });

  it("ignores non-photo blocks when computing the range", () => {
    const date = "2024-05-20T00:00:00Z";
    const timestamp = "2024-05-20T00:00:00";
    const [earliest, latest] = getImageTimestampRange(
      makeContent([makeText(), makePhoto(date), makeVideo("2020-01-01")]),
    );
    expect(earliest).toBe(timestamp);
    expect(latest).toBe(timestamp);
  });

  it("returns [null, null] when all photo dates are missing", () => {
    expect(getImageTimestampRange(makeContent([makePhoto(), makePhoto()]))).toEqual([null, null]);
  });

  it("keeps pre-1970 scanned-film dates instead of treating them as missing", () => {
    const film = "1965-06-15T00:00:00Z";
    expect(getImageTimestampRange(makeContent([makePhoto(film)]))).toEqual([
      "1965-06-15T00:00:00",
      "1965-06-15T00:00:00",
    ]);
  });
});

describe("getAlbum", () => {
  it("uses the repository album and manifest conventions", () => {
    expect({ ALBUMS_DIR, MANIFEST_NAME, MANIFEST_V2_NAME }).toEqual({
      ALBUMS_DIR: "../albums",
      MANIFEST_NAME: "manifest.json",
      MANIFEST_V2_NAME: "album.json",
    });
  });

  it("puts an interactive piece where its still was, and leaves out one without", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-interactive-"));
    const albumDir = path.join(root, "art");
    fs.mkdirSync(albumDir);
    for (const file of ["photo.jpg", "ripples.png"]) {
      fs.writeFileSync(path.join(albumDir, file), "image");
    }
    fs.writeFileSync(
      path.join(albumDir, "album.json"),
      JSON.stringify({
        cover: "ripples.png",
        externals: ["ripples.png", "missing.png"].map((poster) => ({
          type: "interactive",
          href: "https://art.example/ripples/",
          poster,
          title: "Ripples",
          date: "2026-01-02",
        })),
      }),
    );
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    mockDeserialize.mockImplementationOnce(async (serialized) => ({
      ...(serialized as unknown as Content),
      blocks: serialized.blocks.map((block) =>
        block.kind === "photo"
          ? {
              ...block,
              _build: {
                width: 4,
                height: 3,
                exif: {},
                tags: {},
                srcset: [{ src: `/${block.id}@800.avif`, width: 800, height: 600 }],
              },
            }
          : (block as TextBlock),
      ),
      _build: { slug: "art", srcdir: albumDir },
    }));

    try {
      const album = await getAlbum(albumDir);
      expect(
        album.blocks.map(({ kind, id }) => (kind === "text" ? kind : `${kind} ${id}`)),
      ).toEqual(["text", "photo photo.jpg", "interactive ripples.png"]);
      expect(album.blocks[2]).toMatchObject({
        formatting: { cover: true },
        _build: { src: "https://art.example/ripples/", width: 4, height: 3 },
      });
      expect(getImageTimestampRange(album)).toEqual(["2026-01-02T00:00:00", "2026-01-02T00:00:00"]);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("sorts external blocks by manifest sort order", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-sort-test-"));
    const albumDir = path.join(root, "trip");
    fs.mkdirSync(albumDir, { recursive: true });
    fs.writeFileSync(
      path.join(albumDir, "album.json"),
      JSON.stringify({
        sort: "newest-first",
        externals: [
          {
            type: "youtube",
            href: "https://youtube.com/watch?v=older",
            date: "2023-01-01T00:00:00Z",
          },
          {
            type: "youtube",
            href: "https://youtube.com/watch?v=newer",
            date: "2024-01-01T00:00:00Z",
          },
        ],
      }),
    );

    try {
      const album = await getAlbum(albumDir);
      const videoHrefs = album.blocks
        .filter((block): block is VideoBlock => block.kind === "video")
        .map((block) => block.data.href);

      expect(album.blocks[0]?.kind).toBe("text");
      expect(videoHrefs).toEqual([
        "https://youtube.com/watch?v=newer",
        "https://youtube.com/watch?v=older",
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // A random id per build means nothing can address an external: not a search
  // result's "#<name>" deep link, not a shared URL, not the page's own permalink.
  // Declaring a clip that is also sitting in the album directory is an easy
  // mistake, and since ids are the page's DOM anchors, two blocks under one id
  // means a deep link lands on whichever the browser finds first.
  it("does not add a second block for a local clip already discovered on disk", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-external-dupe-"));
    const albumDir = path.join(root, "trip");
    fs.mkdirSync(albumDir, { recursive: true });
    fs.writeFileSync(path.join(albumDir, "clip.mov"), "video");
    fs.writeFileSync(
      path.join(albumDir, "album.json"),
      JSON.stringify({ externals: [{ type: "local", href: "clip.mov" }] }),
    );

    try {
      const album = await getAlbum(albumDir);
      const videoIds = album.blocks.filter((block) => block.kind === "video").map((b) => b.id);

      expect(videoIds).toEqual(["clip.mov"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // The same guard for externals: a manifest that lists one video twice must not
  // produce two blocks under a single id.
  it("does not add the same YouTube external twice", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-external-dupe-"));
    const albumDir = path.join(root, "trip");
    fs.mkdirSync(albumDir, { recursive: true });
    fs.writeFileSync(
      path.join(albumDir, "album.json"),
      JSON.stringify({
        externals: [
          { type: "youtube", href: "https://www.youtube.com/embed/ycyUWULJxdU" },
          { type: "youtube", href: "https://youtu.be/ycyUWULJxdU" },
        ],
      }),
    );

    try {
      const album = await getAlbum(albumDir);
      const videoIds = album.blocks.filter((block) => block.kind === "video").map((b) => b.id);

      expect(videoIds).toEqual(["ycyUWULJxdU.youtube"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("gives external blocks ids that survive a rebuild", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-external-id-"));
    const albumDir = path.join(root, "trip");
    fs.mkdirSync(albumDir, { recursive: true });
    fs.writeFileSync(
      path.join(albumDir, "album.json"),
      JSON.stringify({
        externals: [
          { type: "youtube", href: "https://www.youtube.com/embed/ycyUWULJxdU" },
          { type: "local", href: "clip.mov" },
        ],
      }),
    );

    try {
      const first = await getAlbum(albumDir);
      const second = await getAlbum(albumDir);
      const ids = (album: Awaited<ReturnType<typeof getAlbum>>) =>
        album.blocks.filter((block) => block.kind === "video").map((block) => block.id);

      expect(ids(first)).toEqual(ids(second));
      // The ids match the names the search index stores for the same media, so
      // "/album/trip#<id>" resolves for both kinds of video.
      expect(ids(first)).toEqual(["ycyUWULJxdU.youtube", "clip.mov"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("defaults external blocks to oldest first when no sort order is provided", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-sort-test-"));
    const albumDir = path.join(root, "trip");
    fs.mkdirSync(albumDir, { recursive: true });
    fs.writeFileSync(
      path.join(albumDir, "album.json"),
      JSON.stringify({
        externals: [
          {
            type: "youtube",
            href: "https://youtube.com/watch?v=newer",
            date: "2024-01-01T00:00:00Z",
          },
          {
            type: "youtube",
            href: "https://youtube.com/watch?v=older",
            date: "2023-01-01T00:00:00Z",
          },
        ],
      }),
    );

    try {
      const album = await getAlbum(albumDir);
      const videoHrefs = album.blocks
        .filter((block): block is VideoBlock => block.kind === "video")
        .map((block) => block.data.href);

      expect(videoHrefs).toEqual([
        "https://youtube.com/watch?v=older",
        "https://youtube.com/watch?v=newer",
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not set a 1970-style kicker when no dated photos exist", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-kicker-test-"));
    const albumDir = path.join(root, "trip");
    fs.mkdirSync(albumDir, { recursive: true });
    fs.writeFileSync(path.join(albumDir, "photo.jpg"), "x");

    try {
      const album = await getAlbum(albumDir);
      const titleBlock = album.blocks[0];

      expect(titleBlock?.kind).toBe("text");
      if (titleBlock?.kind === "text") {
        expect(titleBlock.data.kicker).toBe("1 snap");
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("lists only album directories and loads each one", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-list-test-"));
    fs.mkdirSync(path.join(root, "one"));
    fs.mkdirSync(path.join(root, "two"));
    fs.writeFileSync(path.join(root, "README.txt"), "not an album");

    try {
      await expect(getAlbumNames(root)).resolves.toEqual(["one", "two"]);
      await expect(getAlbums(root)).resolves.toHaveLength(2);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("hides test fixture albums unless explicitly included", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-list-test-"));
    const previousIncludeTestAlbums = process.env.ALBUM_INCLUDE_TEST_ALBUMS;
    fs.mkdirSync(path.join(root, "real"));
    fs.mkdirSync(path.join(root, "test-simple"));
    fs.mkdirSync(path.join(root, "test-manifest-v2"));
    delete process.env.ALBUM_INCLUDE_TEST_ALBUMS;

    try {
      await expect(getAlbumNames(root)).resolves.toEqual(["real"]);

      process.env.ALBUM_INCLUDE_TEST_ALBUMS = "1";
      await expect(getAlbumNames(root)).resolves.toEqual([
        "real",
        "test-manifest-v2",
        "test-simple",
      ]);
    } finally {
      if (previousIncludeTestAlbums === undefined) {
        delete process.env.ALBUM_INCLUDE_TEST_ALBUMS;
      } else {
        process.env.ALBUM_INCLUDE_TEST_ALBUMS = previousIncludeTestAlbums;
      }
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("supports the default albums directory adapters without reading media", async () => {
    const readdir = jest.spyOn(fs, "readdirSync").mockReturnValue([]);

    try {
      await expect(getAlbumNames()).resolves.toEqual([]);
      await expect(getAlbums()).resolves.toEqual([]);
      await expect(getAlbumFromName("virtual-default")).resolves.toMatchObject({
        name: "virtual-default",
      });
    } finally {
      readdir.mockRestore();
    }
  });

  it("builds a mixed-media album without including or deleting Zone.Identifier files", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-media-test-"));
    const albumDir = path.join(root, "trip.newest-first");
    fs.mkdirSync(path.join(albumDir, "nested"), { recursive: true });
    fs.writeFileSync(path.join(albumDir, "cover.jpg"), "photo");
    fs.writeFileSync(path.join(albumDir, "clip.MOV"), "video");
    fs.writeFileSync(path.join(albumDir, "ignored.json"), "{}");
    const sidecar = path.join(albumDir, "cover.jpg:Zone.Identifier");
    fs.writeFileSync(sidecar, "zone");

    try {
      const result = await getAlbumWithoutManifest(albumDir);

      expect(result.formatting.sort).toBe("newest-first");
      expect(result.cover).toMatchObject({ data: { src: "cover.jpg" } });
      expect(result.blocks.map(({ kind }) => kind)).toEqual(["text", "photo", "video"]);
      expect(fs.existsSync(sidecar)).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("preserves and includes a photo with sidecar-like text in its name", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-sidecar-test-"));
    const photo = path.join(root, "holiday:Zone.Identifier.jpg");
    fs.writeFileSync(photo, "photo");

    try {
      const result = await getAlbumWithoutManifest(root);

      expect(result.blocks).toHaveLength(2);
      expect(fs.readFileSync(photo, "utf8")).toBe("photo");
    } finally {
      jest.restoreAllMocks();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("loads legacy manifests directly", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-legacy-test-"));
    fs.writeFileSync(
      path.join(root, "manifest.json"),
      JSON.stringify({ name: "legacy", title: "Legacy", formatting: {}, blocks: [] }),
    );

    try {
      await expect(getAlbumWithManifest(root)).resolves.toMatchObject({ name: "legacy" });
      await expect(getAlbum(root)).resolves.toMatchObject({ name: "legacy" });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("applies v2 cover and external-video configuration exactly", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-v2-test-"));
    fs.writeFileSync(path.join(root, "1.jpg"), "photo");
    fs.writeFileSync(path.join(root, "11.jpg"), "photo");
    fs.writeFileSync(
      path.join(root, "album.json"),
      JSON.stringify({
        cover: "1.jpg",
        externals: [
          { type: "youtube", href: "https://youtu.be/undated" },
          { type: "youtube", href: "https://youtu.be/dated", date: "2024-01-01" },
          { type: "local", href: "clip.mp4" },
          { type: "local", href: "dated.mp4", date: "2024-01-02" },
          { type: "local", href: "clip.mp4:Zone.Identifier" },
        ],
      }),
    );

    try {
      const result = await getAlbum(root);
      const photos = result.blocks.filter((block) => block.kind === "photo");
      const videos = result.blocks.filter((block) => block.kind === "video");

      expect(result.cover).toEqual({ src: "1.jpg" });
      expect(photos.find((block) => block.id === "1.jpg")?.formatting?.cover).toBe(true);
      expect(photos.find((block) => block.id === "11.jpg")?.formatting?.cover).not.toBe(true);
      expect(videos).toHaveLength(4);
      expect(videos.map((block) => block.data)).toEqual(
        expect.arrayContaining([
          { type: "youtube", href: "https://youtu.be/undated" },
          { type: "youtube", href: "https://youtu.be/dated", date: "2024-01-01" },
          { type: "local", href: "clip.mp4" },
          { type: "local", href: "dated.mp4", date: "2024-01-02" },
        ]),
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("records a configured cover even when no matching photo exists", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-cover-test-"));
    fs.writeFileSync(path.join(root, "photo.jpg"), "photo");
    fs.writeFileSync(path.join(root, "album.json"), JSON.stringify({ cover: "missing.jpg" }));

    try {
      await expect(getAlbum(root)).resolves.toMatchObject({ cover: { src: "missing.jpg" } });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it.each([
    [["2023-01-01T00:00:00", "2024-01-01T00:00:00"], "oldest-first", "2023–2024 · 2 snaps"],
    [["2011-01-01T00:00:00", "2026-10-12T00:00:00"], "newest-first", "2026–2011 · 2 snaps"],
    [["2024-01-01T00:00:00", "2024-12-31T00:00:00"], "newest-first", "2024 · 2 snaps"],
  ])("derives title years in the album's %s order", async (dates, sort, expected) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-kicker-years-test-"));
    mockDeserialize.mockResolvedValueOnce(
      makeContent([makeText(), makePhoto(dates[1]), makePhoto(dates[0])]),
    );
    fs.writeFileSync(path.join(root, "album.json"), JSON.stringify({ sort }));

    try {
      const result = await getAlbum(root);
      expect(result.formatting.sort).toBe(sort);
      const title = result.blocks[0];
      expect(title?.kind).toBe("text");
      if (title?.kind === "text") expect(title.data.kicker).toBe(expected);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("counts and dates the album's clips in its title, as its home card does", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-kicker-clips-test-"));
    mockDeserialize.mockResolvedValueOnce(
      makeContent([makeText(), makePhoto("2023-01-01T00:00:00"), makeClip("2025-12-01T20:15:51")]),
    );

    try {
      const title = (await getAlbum(root)).blocks[0];
      if (title?.kind === "text") expect(title.data.kicker).toBe("2023–2025 · 2 snaps");
      expect(title?.kind).toBe("text");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("leaves the kicker alone when deserialisation produces no title block", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "album-no-title-test-"));
    mockDeserialize.mockResolvedValueOnce(makeContent([makePhoto("2024-01-01T00:00:00")]));

    try {
      await expect(getAlbum(root)).resolves.toMatchObject({ blocks: [expect.any(Object)] });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("reuses successful album promises and evicts rejected ones", async () => {
    const cachedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "album-cache-test-"));
    const rejectedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "album-reject-test-"));

    try {
      const first = getAlbum(cachedRoot);
      const second = getAlbum(cachedRoot);
      await expect(second).resolves.toBe(await first);

      mockDeserialize.mockRejectedValueOnce(new Error("deserialisation failed"));
      await expect(getAlbum(rejectedRoot)).rejects.toThrow("deserialisation failed");
      await Promise.resolve();
      await expect(getAlbum(rejectedRoot)).resolves.toMatchObject({
        name: path.basename(rejectedRoot),
      });
    } finally {
      fs.rmSync(cachedRoot, { recursive: true, force: true });
      fs.rmSync(rejectedRoot, { recursive: true, force: true });
    }
  });
});
