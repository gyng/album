import type { Block, Content, InteractiveBlock, PhotoBlock, VideoBlock } from "../services/types";
import type { TripPhoto } from "./computeTrips";
import { toVideoBlockEntry } from "./videoBlockEntry";
import { tripPhotoFromBlock } from "./tripPhotoFromBlock";

/**
 * A clip wearing a photograph's shape, so the album surfaces — the home cards,
 * the neighbouring albums, the album's own cover — can draw its poster frame
 * through exactly the components and URL conventions a still uses.
 *
 * The poster the pipeline extracted is addressed by the same
 * `.resized_images/<file>@<size>.avif` URLs as any photo's variants, and
 * `toVideoBlockEntry` supplies it together with the moment the clip was
 * captured. The clip's own `_build.tags` rides along unchanged, so its palette,
 * alt text, geocode and derived zone are read through exactly the keys a
 * photograph's are. Returns null until the poster prepass has run, matching the
 * entry: without a frame there is nothing to draw.
 */
export const videoBlockAsPhotoBlock = (block: Block): PhotoBlock | null => {
  const entry = toVideoBlockEntry(block);
  const srcset = entry?.block._build?.poster?.srcset;
  if (!entry || !srcset || srcset.length === 0) return null;

  return {
    kind: "photo",
    id: entry.anchor,
    // The album-page anchor, so a href derived from this block matches the map
    // and timeline's own clip links.
    data: { src: entry.anchor },
    _build: {
      width: entry.poster.width,
      height: entry.poster.height,
      exif: {
        // The camera and exposure, when the clip's own EXIF recorded them,
        // under the keys a photograph's EXIF uses.
        ...entry.block._build?.camera,
        // The clip's own wall clock, the reading a photograph is dated by.
        ...(entry.capturedAtLocal ? { DateTimeOriginal: entry.capturedAtLocal } : {}),
        // A clip records no OffsetTime of its own; the zone the indexer derived
        // for it is the reading the map and timeline prefer over a camera's tag.
        ...(entry.block._build?.tags?.tz_offset
          ? { OffsetTime: entry.block._build.tags.tz_offset }
          : {}),
      },
      tags: entry.block._build?.tags ?? {},
      srcset,
    },
  };
};

/** A block as a photograph when it is one: a still unchanged, else a clip's poster. */
export const mediaBlockAsPhoto = (block: Block): PhotoBlock | null =>
  block.kind === "photo" ? block : videoBlockAsPhotoBlock(block);

export const isMarkedCover = (block: Block): block is PhotoBlock | InteractiveBlock =>
  (block.kind === "photo" || block.kind === "interactive") && Boolean(block.formatting?.cover);

/**
 * The still a block is drawn by on an album's card: `mediaBlockAsPhoto`, plus an
 * interactive piece's. Separate because statistics read the other, and a piece
 * has no camera, place or hour to count.
 */
export const blockStill = (block: Block): PhotoBlock | null =>
  block.kind === "interactive"
    ? {
        kind: "photo",
        id: block.id,
        data: { src: block.id },
        _build: {
          width: block._build.width,
          height: block._build.height,
          exif: {},
          tags: {},
          srcset: block._build.srcset,
        },
      }
    : mediaBlockAsPhoto(block);

/**
 * The frame an album shows as its cover: the photo or interactive piece
 * explicitly marked as the cover, else its first photograph, else the first
 * clip or piece with a still to draw.
 */
export const coverBlockOf = (blocks: readonly Block[]): PhotoBlock | undefined => {
  const chosen =
    blocks.find(isMarkedCover) ??
    blocks.find((block): block is PhotoBlock => block.kind === "photo");
  if (chosen) return blockStill(chosen) ?? undefined;

  for (const block of blocks) {
    const still = blockStill(block);
    if (still) return still;
  }
  return undefined;
};

/**
 * The clip an album's cover was drawn from, when the cover is one.
 *
 * `coverBlockOf` hands a clip's poster back wearing a photograph's shape, so
 * the block behind it is found by the anchor that poster carries — the block's
 * own id — rather than guessed from the poster's URL. A photograph comes back
 * as itself, so a cover already among `blocks` is a photograph, not a clip.
 */
export const coverClipBlockOf = (blocks: readonly Block[]): VideoBlock | undefined => {
  const cover = coverBlockOf(blocks);
  if (!cover || blocks.includes(cover)) return undefined;

  return blocks.find(
    (block): block is VideoBlock => block.kind === "video" && block.id === cover.id,
  );
};

/**
 * A clip's own trip input: the poster as a photograph, so the clip's palette,
 * tags, alt text and geocode arrive through `tripPhotoFromBlock` exactly as a
 * still's do.
 *
 * Only the moment and place are overridden from the entry: this clip was
 * captured at a wall clock the poster sidecar read and stood at coordinates it
 * recorded as decimals, so there are no EXIF rationals for `tripPhotoFromBlock`
 * to decode them from.
 */
const tripPhotoFromVideoBlock = (album: Content, block: Block): TripPhoto | null => {
  const entry = toVideoBlockEntry(block);
  const asPhoto = videoBlockAsPhotoBlock(block);
  if (!entry || !asPhoto) return null;

  return {
    ...tripPhotoFromBlock(album, asPhoto),
    date: entry.capturedAtLocal,
    lat: entry.decLat,
    lng: entry.decLng,
    mediaKind: "video",
  };
};

/**
 * Every dated piece of an album as trip input: photographs and clips alike.
 *
 * The two callers — the build, over every album, and the album page, over its
 * own blocks — must read a piece of media identically or the same journey
 * renders differently depending on which page asked.
 */
export const albumTripPhotos = (album: Content): TripPhoto[] =>
  album.blocks.flatMap((block) => {
    if (block.kind === "photo") {
      return [tripPhotoFromBlock(album, block)];
    }
    const clip = tripPhotoFromVideoBlock(album, block);
    return clip ? [clip] : [];
  });
