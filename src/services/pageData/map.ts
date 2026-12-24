import { getDegLatLngFromExif } from "../../util/dms2deg";
import { getMapPhotoHref, hasMapCoordinates } from "../../util/mapSearchIndex";
import { packMapWorldEntry, type MapWorldEntryRow } from "../../util/pageDataRows";
import type { MapWorldEntry, MapZone } from "../../util/pageDataTypes";
import { getAlbums } from "../album";
import { toVideoBlockEntry } from "../../util/videoBlockEntry";

export type MapPageData = { photoRows: MapWorldEntryRow[]; zones: MapZone[] };

/** One sample of a zone is enough for this many degrees around it. */
const ZONE_GRID_DEGREES = 3;

/**
 * Which time zone is kept where, from the places the indexer looked up. The sun
 * map tells the time by it: a photograph's own offset only holds on its date.
 */
const collectZones = (located: LocatedEntry[]): MapZone[] => {
  const zones = new Map<string, MapZone>();
  for (const { zone, entry } of located) {
    if (!zone || entry.decLng === null || entry.decLat === null) continue;
    const cell = [entry.decLng, entry.decLat].map((at) => Math.floor(at / ZONE_GRID_DEGREES));
    const key = [zone, ...cell].join("/");
    if (!zones.has(key)) {
      zones.set(key, [zone, Number(entry.decLng.toFixed(1)), Number(entry.decLat.toFixed(1))]);
    }
  }

  return [...zones.values()];
};

// A geotagged clip is a place you stood, the same as a photo taken beside it.
// Its coordinates come from the container's own location tag, read when the
// poster frame was extracted, and the frame is what the map draws.
type LocatedEntry = { zone: string | undefined; entry: MapWorldEntry };

const videoMapEntries = (album: Awaited<ReturnType<typeof getAlbums>>[number]) =>
  album.blocks.flatMap((block): LocatedEntry[] => {
    const video = toVideoBlockEntry(block);
    if (!video || video.decLat === null || video.decLng === null) return [];
    const tags = video.block._build?.tags;
    const color = tags?.colors?.[0];

    return [
      {
        zone: tags?.tz_name,
        entry: {
          album: album._build.slug,
          mediaKind: "video",
          clipPath: `../albums/${album._build.slug}/${video.anchor}`,
          src: video.poster,
          decLng: video.decLng,
          decLat: video.decLat,
          date: video.capturedAtLocal,
          // The zone the indexer derived for the clip, as a photograph's pin has.
          dateOffset: tags?.tz_offset ?? null,
          href: `/album/${album._build.slug}#${encodeURIComponent(video.anchor)}`,
          // The poster's own colour from the clip's indexed row, as a photograph's.
          placeholderColor: color
            ? `rgba(${color[0]}, ${color[1]}, ${color[2]}, 1)`
            : "transparent",
          placeholderHeight: video.poster.height,
          placeholderWidth: video.poster.width,
        },
      },
    ];
  });

export const loadMapPageData = async (): Promise<MapPageData> => {
  const albums = await getAlbums();
  const located = albums.flatMap((album) => [
    ...videoMapEntries(album),
    ...album.blocks.filter(hasMapCoordinates).flatMap((photo) => {
      const src = photo._build.srcset?.[0];
      if (!src) return [];
      const {
        GPSLongitude,
        GPSLatitude,
        GPSLongitudeRef,
        GPSLatitudeRef,
        DateTimeOriginal,
        OffsetTime,
      } = photo._build.exif;
      const { decLng, decLat } = getDegLatLngFromExif({
        ...(GPSLongitude !== undefined ? { GPSLongitude } : {}),
        ...(GPSLatitude !== undefined ? { GPSLatitude } : {}),
        ...(GPSLongitudeRef !== undefined ? { GPSLongitudeRef } : {}),
        ...(GPSLatitudeRef !== undefined ? { GPSLatitudeRef } : {}),
      });
      const color = photo._build.tags?.colors?.[0];
      const entry: MapWorldEntry = {
        album: album._build.slug,
        src,
        decLng,
        decLat,
        date: DateTimeOriginal ?? null,
        // Derived-from-location wins over the camera's own tag; see Photo.tsx.
        dateOffset: photo._build.tags?.tz_offset ?? OffsetTime ?? null,
        href: getMapPhotoHref(album._build.slug, photo),
        placeholderColor: color ? `rgba(${color[0]}, ${color[1]}, ${color[2]}, 1)` : "transparent",
        placeholderHeight: photo._build.height,
        placeholderWidth: photo._build.width,
      };
      return [{ zone: photo._build.tags?.tz_name, entry }];
    }),
  ]);
  return {
    photoRows: located.map(({ entry }) => packMapWorldEntry(entry)),
    zones: collectZones(located),
  };
};
