import fs from "fs";
import path from "path";
import { v4 } from "uuid";
import { deserializeContentBlock } from "./deserialize";
import {
  Block,
  Content,
  SerializedContent,
  SerializedPhotoBlock,
  SerializedTextBlock,
  V2AlbumMetadata,
  InteractiveBlock,
  InteractiveData,
  PhotoBlock,
} from "./types";
import { isVideoFile } from "./video";
import { isSupportedMediaFile } from "./albumMedia";
import { siteConfig } from "../lib/siteConfig";
import { interactiveSrc } from "./interactive";
import { parseYoutubeVideoId, youtubeMediaFilename } from "./youtubeExternal";
import { incrementBuildCounter, measureBuild } from "./buildTiming";
import { formatSnapCount } from "../util/mediaCount";
import { toVideoBlockEntry } from "../util/videoBlockEntry";
import {
  exifWallClockTimestamp,
  normaliseExifWallClockIso,
  parseExifLocalDateTime,
} from "../util/exifTime";

/**
 * Where album folders live, relative to `src/`.
 *
 * This is a data-format constant as much as a path: the search database keys
 * every photo by this prefix (`../albums/<album>/<file>`), and
 * `deserialize.ts` looks rows up by that exact string. An absolute path would
 * still list albums correctly but would match nothing in the index, producing a
 * clean build with no tags, alt text or colours — so it is rejected outright
 * rather than accepted and silently half-working.
 */
export const ALBUMS_DIR = ((configured: string): string => {
  if (path.isAbsolute(configured)) {
    throw new Error(
      `paths.albumsDir must be relative to src/ (got "${configured}"). ` +
        "The search index keys photos by this prefix, so an absolute path matches no indexed row.",
    );
  }

  return configured;
})(siteConfig.paths.albumsDir);
export const MANIFEST_NAME = "manifest.json";
export const MANIFEST_V2_NAME = "album.json";

// The committed CI fixture albums (albums/test-*) live alongside real albums
// in a full working copy, so production listings must hide them. E2E builds
// opt back in via ALBUM_INCLUDE_TEST_ALBUMS=1 (set by build:e2e); pass it to
// `npm run dev` too when running test:e2e:reuse against a dev server.
const isHiddenFixtureAlbum = (name: string): boolean =>
  name.startsWith("test-") && process.env.ALBUM_INCLUDE_TEST_ALBUMS !== "1";

const listAlbumDirectories = (albumsPath: string): string[] => {
  return fs.readdirSync(albumsPath).filter((it) => {
    return !isHiddenFixtureAlbum(it) && fs.lstatSync(path.join(albumsPath, it)).isDirectory();
  });
};

const isZoneIdentifierFile = (filename: string): boolean => {
  return filename.toLowerCase().endsWith(":zone.identifier");
};

const listAlbumMediaFiles = (albumPath: string): string[] => {
  const candidates = fs
    .readdirSync(albumPath)
    .filter((it) => !fs.lstatSync(path.join(albumPath, it)).isDirectory())
    .filter((it) => !it.match(/\.json$/))
    // Discovery is read-only: ignore Windows sidecars, never delete sources.
    .filter((it) => !isZoneIdentifierFile(it));

  const supported = candidates.filter(isSupportedMediaFile);

  // Without this filter a folder of iPhone exports (.HEIC alongside .AAE edit
  // sidecars) reached sharp and failed the whole build. Report what was passed
  // over rather than dropping it silently — a skipped photo looks like a bug.
  const skipped = candidates.filter((it) => !isSupportedMediaFile(it));
  if (skipped.length > 0) {
    console.warn(
      `[album] ${path.basename(albumPath)}: skipped ${skipped.length} unsupported file(s): ` +
        `${skipped.slice(0, 10).join(", ")}${skipped.length > 10 ? ", …" : ""}`,
    );
  }

  return supported;
};

/** A date written in a manifest, which may name only the day. */
const declaredWallClock = (raw: string | undefined): string | undefined =>
  raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw;

export const getBlockDate = (block: Block): number => {
  if (block.kind === "text") {
    return 1;
  }
  if (block.kind === "photo") {
    return exifWallClockTimestamp(block._build?.exif?.DateTimeOriginal) ?? 0;
  }
  if (block.kind === "video" || block.kind === "interactive") {
    return exifWallClockTimestamp(declaredWallClock(block.data.date)) ?? 0;
  }
  return 0;
};

const sortBlocksByDate = (
  blocks: Block[],
  sortOrder: "newest-first" | "oldest-first" = "oldest-first",
): Block[] => {
  return blocks.sort((a, b) =>
    sortOrder === "newest-first"
      ? getBlockDate(b) - getBlockDate(a)
      : getBlockDate(a) - getBlockDate(b),
  );
};

/** An album's media: its photographs, interactive pieces, and the clips that have a poster. */
const isAlbumMedia = (block: Block): boolean =>
  block.kind === "photo" || block.kind === "interactive" || toVideoBlockEntry(block) !== null;

export const getImageTimestampRange = (album: Content): [string | null, string | null] => {
  let earliest: string | null = null;
  let latest: string | null = null;
  for (const block of album.blocks) {
    // A clip is dated by its own wall clock, the same reading a photograph's
    // EXIF gives; the home card already counts and dates albums by both.
    const raw =
      block.kind === "photo"
        ? block._build?.exif?.DateTimeOriginal
        : block.kind === "interactive"
          ? declaredWallClock(block.data.date)
          : toVideoBlockEntry(block)?.capturedAtLocal;
    const dt = normaliseExifWallClockIso(raw);
    if (!dt) continue;
    if (earliest === null || dt < earliest) earliest = dt;
    if (latest === null || dt > latest) latest = dt;
  }
  return [earliest, latest];
};

export const getAlbumNames = async (albumsPath = ALBUMS_DIR): Promise<string[]> => {
  return measureBuild("album.getAlbumNames", async () => {
    return listAlbumDirectories(albumsPath);
  });
};

export const getAlbums = (albumsPath = ALBUMS_DIR): Promise<Content[]> => {
  return measureBuild("album.getAlbums", async () => {
    const albumNames = listAlbumDirectories(albumsPath);

    incrementBuildCounter("album.getAlbums.calls");
    incrementBuildCounter("album.getAlbums.albumCount", albumNames.length);

    const albums = Promise.all(
      albumNames.map((an) => {
        return getAlbum(path.join(albumsPath, an));
      }),
    );
    return albums;
  });
};

export const getAlbumFromName = (albumName: string): Promise<Content> => {
  return measureBuild("album.getAlbumFromName", async () => {
    return getAlbum(path.join(ALBUMS_DIR, albumName));
  });
};

export const getAlbumWithoutManifest = async (albumPath: string): Promise<Content> => {
  return measureBuild("album.getAlbumWithoutManifest", async () => {
    const mediaFiles = listAlbumMediaFiles(albumPath);

    const photos = mediaFiles.filter((it) => !isVideoFile(it));
    const videos = mediaFiles.filter((it) => isVideoFile(it));

    incrementBuildCounter("album.getAlbumWithoutManifest.photoCount", photos.length);
    incrementBuildCounter("album.getAlbumWithoutManifest.videoCount", videos.length);

    const dirname = path.basename(albumPath);

    const titleBlock: SerializedTextBlock = {
      kind: "text",
      id: v4(),
      data: {
        title: dirname,
      },
    };

    const photoBlocks: SerializedPhotoBlock[] = photos.map((p) => ({
      kind: "photo",
      id: p,
      data: {
        src: p,
      },
    }));

    const videoBlocks = videos.map((v) => ({
      kind: "video" as const,
      id: v,
      data: {
        type: "local" as const,
        href: v,
      },
    }));

    const coverBlock: SerializedPhotoBlock | null =
      photoBlocks.find((b) => path.parse(b.data.src).name === "cover") ?? null;

    const anonymousManifest: SerializedContent = {
      name: dirname,
      title: dirname,
      ...(coverBlock ? { cover: coverBlock } : {}),
      formatting: {
        sort: dirname.includes(".newest-first") ? "newest-first" : "oldest-first",
      },
      blocks: [titleBlock, ...photoBlocks, ...videoBlocks],
    };

    return deserializeContentBlock(anonymousManifest, albumPath);
  });
};

export const getAlbumWithManifest = async (
  /** Directory, eg, `public/data/albums/foobar` */
  rootRelativePath: string,
): Promise<Content> => {
  return measureBuild("album.getAlbumWithManifest", async () => {
    const txt = fs.readFileSync(path.join(rootRelativePath, MANIFEST_NAME), "utf-8");
    const manifest = JSON.parse(txt);
    return deserializeContentBlock(manifest, rootRelativePath);
  });
};

const loadV2Manifest = (albumPath: string): V2AlbumMetadata | null => {
  const v2Path = path.join(albumPath, MANIFEST_V2_NAME);
  if (!fs.existsSync(v2Path)) {
    return null;
  }

  const v2Config = fs.readFileSync(v2Path, "utf-8");
  return JSON.parse(v2Config) as V2AlbumMetadata;
};

/**
 * Puts a piece where its still was found: the still is an ordinary image in the
 * album's folder, so it arrives as a photograph, already sized and encoded.
 */
const applyInteractivePiece = (manifest: Content, albumPath: string, data: InteractiveData) => {
  const src = interactiveSrc(path.basename(albumPath), data.href ?? "");
  const index = manifest.blocks.findIndex((block) => isPhotoBlockWithSrc(block, data.poster ?? ""));
  const still = manifest.blocks[index];
  if (!data.title || !src || still?.kind !== "photo") {
    const problem = !data.title
      ? "it has no title"
      : !src
        ? "its href must be an https address or a page in a folder of the album"
        : "its poster must be an image in the album's folder, used by no other piece";
    console.warn(
      `[album] ${path.basename(albumPath)}: left out interactive piece ${data.title ?? data.href}: ${problem}`,
    );
    return;
  }
  const { width, height, srcset } = still._build;
  manifest.blocks[index] = {
    kind: "interactive",
    id: still.id,
    data,
    formatting: { cover: Boolean(still.formatting?.cover) },
    _build: { src, width, height, srcset },
  };
};

const appendExternalBlocks = (
  manifest: Content,
  albumPath: string,
  externals?: V2AlbumMetadata["externals"],
): void => {
  const hasBlockId = (id: string): boolean =>
    manifest.blocks.some((block) => block.kind === "video" && block.id === id);

  externals?.forEach((ext) => {
    if (ext.type === "interactive") {
      applyInteractivePiece(manifest, albumPath, ext);
      return;
    }

    // Omit `date` when absent — an explicit `undefined` in a block's data
    // aborts the static build via Next's isSerializableProps check.
    if (ext.type === "youtube") {
      // Ids are the block's DOM anchor, so a fresh uuid per build would leave
      // every external unaddressable — a search result's "/album/x#<name>" link,
      // a shared URL and the page's own permalink would all point at nothing.
      // The video id is the same name the poster cache and the search index use
      // for this external, so one name resolves everywhere.
      const videoId = parseYoutubeVideoId(ext.href);
      const youtubeId = videoId ? youtubeMediaFilename(videoId) : ext.href;
      // The same video declared twice — as an embed URL and a short link, say —
      // is one video, and two blocks sharing an id make its anchor ambiguous.
      if (hasBlockId(youtubeId)) {
        return;
      }

      manifest.blocks.push({
        kind: "video",
        id: youtubeId,
        data: {
          type: "youtube",
          href: ext.href,
          ...(ext.date !== undefined ? { date: ext.date } : {}),
        },
      });
      return;
    }

    if (isZoneIdentifierFile(ext.href)) {
      return;
    }

    // A local external is a file in the album, and files discovered on disk are
    // keyed by their filename — declaring one in the manifest must not give it a
    // different anchor, nor a second block under the same one. Ids are the
    // page's DOM anchors: two blocks sharing one means a deep link lands on
    // whichever the browser happens to find first.
    const id = path.basename(ext.href);
    if (hasBlockId(id)) {
      return;
    }

    manifest.blocks.push({
      kind: "video",
      id,
      data: {
        type: "local",
        href: ext.href,
        ...(ext.date !== undefined ? { date: ext.date } : {}),
      },
    });
  });
};

const isPhotoBlockWithSrc = (block: Block, src: string): block is PhotoBlock => {
  // Match the exact file (basename equality), not a substring — otherwise a
  // cover of "1.jpg" would also match "11.jpg". The block's src is a stripped
  // public path by this point; the manifest cover is a bare filename.
  return block.kind === "photo" && path.basename(block.data.src) === path.basename(src);
};

const applyCoverSelection = (manifest: Content, cover?: string): void => {
  if (!cover) {
    return;
  }

  manifest.cover = { src: cover };
  const coverBlock = manifest.blocks.find(
    (block): block is PhotoBlock | InteractiveBlock =>
      isPhotoBlockWithSrc(block, cover) || (block.kind === "interactive" && block.id === cover),
  );

  if (coverBlock) {
    coverBlock.formatting = { ...coverBlock.formatting, cover: true };
  }
};

const moveTextBlocksToTop = (blocks: Block[]): Block[] => {
  const textBlocks = blocks.filter((b) => b.kind === "text");
  const otherBlocks = blocks.filter((b) => b.kind !== "text");
  return [...textBlocks, ...otherBlocks];
};

const applyTitleKickerDefaults = (manifest: Content): void => {
  const title = manifest.blocks.at(0);
  if (title?.kind !== "text") {
    return;
  }

  const [earliest, latest] = getImageTimestampRange(manifest);
  const photoCount = manifest.blocks.filter(isAlbumMedia).length;
  const count = formatSnapCount(photoCount, manifest.blocks);
  if (earliest == null || latest == null) {
    title.data.kicker = title.data.kicker ? `${title.data.kicker} · ${count}` : count;
    return;
  }

  // Display the range in the same direction as the photographs.
  // getImageTimestampRange only returns values accepted and normalised by the
  // same EXIF wall-clock parser, so these years are guaranteed to exist.
  const newestFirst = manifest.formatting.sort === "newest-first";
  const from = parseExifLocalDateTime(newestFirst ? latest : earliest)!.year;
  const to = parseExifLocalDateTime(newestFirst ? earliest : latest)!.year;
  title.data.kicker = `${from}${to === from ? "" : `–${to}`} · ${count}`;
};

const albumPromiseCache = new Map<string, Promise<Content>>();

// TODO: Add option to not optimise images until build time
export const getAlbum = async (
  /** Directory, eg, public/data/albums/simple */
  albumPath: string,
): Promise<Content> => {
  const cached = albumPromiseCache.get(albumPath);

  if (cached) {
    incrementBuildCounter("album.getAlbum.cacheHits");
    return cached;
  }

  incrementBuildCounter("album.getAlbum.cacheMisses");
  const pending = measureBuild("album.getAlbum", async () => {
    // v1 manifest: legacy support from LoL, internal serialisation format
    const isManifest = fs.existsSync(path.join(albumPath, MANIFEST_NAME));

    // V2 manifest exists: use it instead of v1 manifest
    const v2Manifest = loadV2Manifest(albumPath);

    if (isManifest && !v2Manifest) {
      // Warning: deprecated!
      return getAlbumWithManifest(albumPath);
    }

    // This may be a v2 manifest
    // Get deserialised
    let manifest = await getAlbumWithoutManifest(albumPath);

    // Sort by date
    manifest.blocks = sortBlocksByDate(manifest.blocks);

    if (v2Manifest) {
      appendExternalBlocks(manifest, albumPath, v2Manifest.externals);
      applyCoverSelection(manifest, v2Manifest.cover);
    }

    const sortOrder = v2Manifest?.sort ?? "oldest-first";
    manifest.formatting.sort = sortOrder;
    manifest.blocks = sortBlocksByDate(manifest.blocks, sortOrder);
    manifest.blocks = moveTextBlocksToTop(manifest.blocks);
    applyTitleKickerDefaults(manifest);

    return manifest;
  });

  albumPromiseCache.set(albumPath, pending);
  void pending.catch(() => {
    albumPromiseCache.delete(albumPath);
  });

  return pending;
};
