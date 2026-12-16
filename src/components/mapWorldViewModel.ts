import {
  exifWallClockTimestamp,
  formatExifOffsetSuffix,
  parseExifLocalDateTime,
} from "../util/exifTime";
import { DEFAULT_RECENCY_RAMP, recencyColor, type RecencyRamp } from "../util/mapColor";
import type { MapWorldEntry } from "../util/pageDataTypes";

export type MapBounds = {
  north: number;
  south: number;
  east: number;
  west: number;
};

export type PhotoDateStats = {
  oldest: MapWorldEntry | undefined;
  newest: MapWorldEntry | undefined;
  oldestMs: number | null;
  range: number;
};

export type PhotoWithStyle = MapWorldEntry & {
  relative: number;
  markerColor: string;
};

const SHORT_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const pad2 = (value: number): string => String(value).padStart(2, "0");

export const formatMapPhotoDate = (value: string | null): string | null => {
  const date = parseExifLocalDateTime(value);
  return date ? `${date.day} ${SHORT_MONTH_NAMES[date.month - 1]} ${date.year}` : null;
};

export const formatMapPhotoDateTime = (
  value: string | null,
  offset?: string | null,
): string | null => {
  const date = parseExifLocalDateTime(value);
  return date
    ? `${date.day} ${SHORT_MONTH_NAMES[date.month - 1]} ${date.year}, ` +
        `${pad2(date.hour)}:${pad2(date.minute)}${formatExifOffsetSuffix(offset)}`
    : null;
};

export const getPhotoDateStats = (photos: MapWorldEntry[]): PhotoDateStats => {
  let oldest: MapWorldEntry | undefined;
  let newest: MapWorldEntry | undefined;
  let min = Infinity;
  let max = -Infinity;
  for (const photo of photos) {
    const ms = exifWallClockTimestamp(photo.date);
    if (ms === null) continue;
    // Preserve the first oldest and last newest when timestamps tie.
    if (ms < min) {
      min = ms;
      oldest = photo;
    }
    if (ms >= max) {
      max = ms;
      newest = photo;
    }
  }
  return { oldest, newest, oldestMs: oldest ? min : null, range: oldest ? max - min : 0 };
};

export const stylePhotosByRecency = (
  photos: MapWorldEntry[],
  dateStats: PhotoDateStats,
  /** The basemap's own two ends, where it has them. */
  ramp: RecencyRamp = DEFAULT_RECENCY_RAMP,
): PhotoWithStyle[] =>
  photos
    .map((photo) => ({ photo, ms: exifWallClockTimestamp(photo.date) }))
    .sort(
      (left, right) =>
        (left.ms ?? Number.NEGATIVE_INFINITY) - (right.ms ?? Number.NEGATIVE_INFINITY),
    )
    .map(({ photo, ms }) => {
      const rawRelative =
        dateStats.range > 0 && ms !== null && dateStats.oldestMs !== null
          ? (ms - dateStats.oldestMs) / dateStats.range
          : 0;
      const relative = Number.isFinite(rawRelative) ? Math.min(1, Math.max(0, rawRelative)) : 0;

      return {
        ...photo,
        relative,
        markerColor: recencyColor(relative, ramp),
      };
    });

export const filterPhotosByBounds = (
  photos: PhotoWithStyle[],
  bounds: MapBounds | null,
): PhotoWithStyle[] => {
  if (!bounds) {
    return [];
  }

  // A wrapped map may report 179…181 or 179…−179 for the same view.
  const east = bounds.east < bounds.west ? bounds.east + 360 : bounds.east;
  const centre = (bounds.west + east) / 2;
  const wrapped = bounds.west < -180 || east > 180;
  return photos.filter((photo) => {
    if (photo.decLat === null || photo.decLng === null) {
      return false;
    }

    if (photo.decLat < bounds.south || photo.decLat > bounds.north) return false;
    const lng = wrapped
      ? photo.decLng + 360 * Math.round((centre - photo.decLng) / 360)
      : photo.decLng;
    return lng >= bounds.west && lng <= east;
  });
};

const normaliseMapSearchText = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

// Normalising every caption and keyword dominates a search. Do it once
// when the downloaded index or the album changes, then only fold the query.
export const createMapSearch = <T extends MapWorldEntry>(
  photos: T[],
  searchTextByHref: ReadonlyMap<string, string>,
) => {
  const corpus = photos.map((photo) =>
    normaliseMapSearchText(
      `${photo.album} ${photo.date ?? ""} ${photo.href} ${searchTextByHref.get(photo.href) ?? ""}`,
    ),
  );
  return (query: string): T[] => {
    const terms = normaliseMapSearchText(query).split(/\s+/).filter(Boolean);
    if (!terms.length) return photos;
    return photos.filter((_, index) => terms.every((term) => corpus[index]!.includes(term)));
  };
};

export const getLegendYears = (
  dateStats: Pick<PhotoDateStats, "oldest" | "newest">,
): { older: string; newer: string } => {
  const older = dateStats.oldest?.date?.match(/^\d{4}/)?.[0] ?? null;
  const newer = dateStats.newest?.date?.match(/^\d{4}/)?.[0] ?? null;

  if (!older || !newer || older === newer) {
    return { older: "Older", newer: "Newer" };
  }

  return { older, newer };
};

/* -------------------------------------------------------------------------- */
/* Thumbnail reveal                                                            */
/* -------------------------------------------------------------------------- */

/**
 * What the photo markers are doing about their thumbnails right now.
 *
 * `hidden` is the bulk GPU layer, `shown` is a DOM marker each with its image.
 * `warming` is neither: still the GPU layer, but close enough to the reveal
 * that the images worth showing are worth fetching, so the swap lands on
 * pictures the browser already has rather than on empty boxes.
 */
export type ThumbnailStage = "hidden" | "warming" | "shown";

/** Above this zoom the markers carry their thumbnails. */
export const THUMBNAIL_REVEAL_ZOOM = 8.5;
/**
 * And below *this* one they give them up again — deliberately not the same
 * number. A single threshold is a coin balanced on its edge: a trackpad pinch
 * or a momentum zoom settling on 8.5 flips the entire marker path, GPU layer to
 * DOM markers and back, on consecutive frames. The gap is the wobble a gesture
 * is allowed before the map changes its mind.
 */
export const THUMBNAIL_HIDE_ZOOM = 8.2;
/**
 * Where the images start loading, half a zoom level before anything shows them.
 * A thumbnail that arrives with the marker fades in from nothing; one that has
 * to be fetched first shows its placeholder colour, then snaps to the photo.
 */
export const THUMBNAIL_WARM_ZOOM = 8;

export const nextThumbnailStage = (zoom: number, current: ThumbnailStage): ThumbnailStage => {
  // Which threshold applies depends on where the markers already are: the
  // reveal zoom going up, the lower hide zoom coming back down.
  const revealed = current === "shown" ? zoom >= THUMBNAIL_HIDE_ZOOM : zoom > THUMBNAIL_REVEAL_ZOOM;
  if (revealed) {
    return "shown";
  }

  return zoom > THUMBNAIL_WARM_ZOOM ? "warming" : "hidden";
};
