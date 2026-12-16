import { exifWallClockTimestamp } from "../util/exifTime";
import type { MapWorldEntry } from "../util/pageDataTypes";

const EARTH_RADIUS_KM = 6371;
const MAX_DIRECTOR_STOPS = 24;
type LocatedMapWorldEntry = MapWorldEntry & { decLat: number; decLng: number };

const isLocated = (photo: MapWorldEntry): photo is LocatedMapWorldEntry =>
  typeof photo.decLat === "number" && typeof photo.decLng === "number";

// The toolbar needs the number of distinct stops even when the tour is off.
// Stop as soon as the tour is full, without planning its itinerary.
export const countMapDirectorStops = (photos: readonly MapWorldEntry[]): number => {
  const stops = new Set<string>();
  for (const photo of photos) {
    if (!isLocated(photo)) continue;
    stops.add(photo.href);
    if (stops.size === MAX_DIRECTOR_STOPS) break;
  }
  return stops.size;
};

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

const distanceKm = (left: LocatedMapWorldEntry, right: LocatedMapWorldEntry): number => {
  const latDelta = radians(right.decLat - left.decLat);
  const lngDelta = radians(right.decLng - left.decLng);
  const a =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(radians(left.decLat)) * Math.cos(radians(right.decLat)) * Math.sin(lngDelta / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const geographicNovelty = (kilometres: number): number =>
  Math.min(1, Math.log1p(kilometres) / Math.log1p(12_000));

/**
 * Build a deterministic tour with useful visual pacing from metadata already
 * present on the map. The current pool may itself be keyword-, album-, date-,
 * or eventually semantic-filtered; the director only decides its order.
 */
export const buildMapDirectorSequence = (
  photos: MapWorldEntry[],
  limit = MAX_DIRECTOR_STOPS,
): MapWorldEntry[] => {
  if (limit <= 0) return [];
  const candidates = photos.filter(isLocated).map((photo) => ({
    photo,
    timestamp: exifWallClockTimestamp(photo.date) ?? Number.NEGATIVE_INFINITY,
    nearestKm: Infinity,
  }));
  if (!candidates.length) return [];

  let previous = candidates[0]!;
  for (const candidate of candidates) {
    if (
      candidate.timestamp > previous.timestamp ||
      (candidate.timestamp === previous.timestamp &&
        candidate.photo.href.localeCompare(previous.photo.href) < 0)
    ) {
      previous = candidate;
    }
  }
  const sequence = [previous.photo];
  const used = new Set([previous.photo.href]);
  const usedAlbums = new Set([previous.photo.album]);
  const targetLength = Math.min(limit, candidates.length);

  while (sequence.length < targetLength) {
    let best: (typeof candidates)[number] | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;

    for (const candidate of candidates) {
      if (used.has(candidate.photo.href)) continue;
      // Only the latest stop can lower the distance to the tour so far.
      const distance = distanceKm(previous.photo, candidate.photo);
      candidate.nearestKm = Math.min(candidate.nearestKm, distance);
      const distanceFromPrevious = geographicNovelty(distance);
      const distanceFromTour = geographicNovelty(candidate.nearestKm);
      const albumNovelty = usedAlbums.has(candidate.photo.album) ? 0 : 1;
      const previousMs = previous.timestamp;
      const candidateMs = candidate.timestamp;
      const temporalNovelty =
        Number.isFinite(previousMs) && Number.isFinite(candidateMs)
          ? Math.min(1, Math.abs(candidateMs - previousMs) / (1000 * 60 * 60 * 24 * 365 * 4))
          : 0;
      const score =
        distanceFromPrevious * 0.55 +
        distanceFromTour * 0.25 +
        albumNovelty * 0.15 +
        temporalNovelty * 0.05;

      if (score > bestScore || (score === bestScore && candidate.photo.href < best!.photo.href)) {
        best = candidate;
        bestScore = score;
      }
    }

    if (!best) {
      break;
    }
    previous = best;
    sequence.push(best.photo);
    used.add(best.photo.href);
    usedAlbums.add(best.photo.album);
  }

  return sequence;
};
