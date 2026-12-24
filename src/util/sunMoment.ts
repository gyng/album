/**
 * The moment the sun map is lit for, and the clock it is read by.
 *
 * An instant is what decides the light; a wall clock is what a reader sets and
 * reads. The two are joined by the zone of the place on screen, which the
 * photographs know: each carries the offset its own location was keeping.
 */
import { lightAt, LIGHTS } from "./daylight";
import { exifInstantTimestamp, parseExifLocalDateTime, parseExifOffsetMinutes } from "./exifTime";
import type { MapWorldEntry, MapZone } from "./pageDataTypes";
import type { SunPosition } from "./sunPosition";

const MINUTE_MS = 60_000;

export type Place = { lng: number; lat: number };
type Dated = Pick<MapWorldEntry, "date" | "dateOffset" | "decLat" | "decLng">;

/** The clock a place would keep if the sun alone set it. */
const solarOffset = (lng: number): number => Math.round(lng / 15) * 60;

/** When a photograph was taken, or null where it has no date. */
export const momentOfPhoto = (photo: Dated): number | null => {
  const exact = exifInstantTimestamp(photo.date, photo.dateOffset);
  if (exact !== null) return exact;

  const clock = parseExifLocalDateTime(photo.date);
  if (!clock || photo.decLng === null) return null;

  return (
    Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute, clock.second) -
    solarOffset(photo.decLng) * MINUTE_MS
  );
};

/** Too far to say anything about this place at all. */
const NEARBY_DEGREES = 12;

const nearestTo = <T>(place: Place, items: readonly T[], at: (item: T) => Place | null) => {
  const shrink = Math.cos((place.lat * Math.PI) / 180);
  let nearest: T | null = null;
  let closest = NEARBY_DEGREES;
  for (const item of items) {
    const position = at(item);
    if (!position) continue;
    const distance = Math.hypot((position.lng - place.lng) * shrink, position.lat - place.lat);
    if (distance <= closest) {
      closest = distance;
      nearest = item;
    }
  }

  return nearest;
};

/** Minutes east of UTC in a named zone, with its clock changes; null if it is not known here. */
const offsetInZone = (zone: string, instant: number): number | null => {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    }).formatToParts(instant);
    const read = (type: Intl.DateTimeFormatPartTypes): number =>
      Number(parts.find((part) => part.type === type)?.value);
    const local = Date.UTC(
      read("year"),
      read("month") - 1,
      read("day"),
      read("hour"),
      read("minute"),
    );

    return Math.round((local - instant) / MINUTE_MS);
  } catch {
    return null;
  }
};

/**
 * Minutes east of UTC at a place.
 *
 * The zone of the nearest located photograph says, on any date. A map handed no
 * zones goes by the offset its nearest photograph was taken in, and where nobody
 * has photographed, longitude decides.
 */
export const offsetAt = (
  zones: readonly MapZone[],
  photos: readonly Dated[],
  place: Place,
  instant: number,
): number => {
  const zone = nearestTo(place, zones, ([, lng, lat]) => ({ lng, lat }));
  const named = zone ? offsetInZone(zone[0], instant) : null;
  if (named !== null) return named;

  const photo = nearestTo(place, photos, ({ dateOffset, decLat, decLng }) =>
    dateOffset && decLat !== null && decLng !== null ? { lng: decLng, lat: decLat } : null,
  );

  return parseExifOffsetMinutes(photo?.dateOffset) ?? solarOffset(place.lng);
};

export type LocalClock = {
  /** `YYYY-MM-DD`, as a date field holds it. */
  day: string;
  minutes: number;
};

export const toLocalClock = (instant: number, offset: number): LocalClock => {
  const local = new Date(instant + offset * MINUTE_MS);

  return {
    day: local.toISOString().slice(0, 10),
    minutes: local.getUTCHours() * 60 + local.getUTCMinutes(),
  };
};

/** Null while a date field is empty or half typed. */
export const fromLocalClock = ({ day, minutes }: LocalClock, offset: number): number | null => {
  const midnight = Date.parse(`${day}T00:00:00Z`);

  return Number.isNaN(midnight) ? null : midnight + (minutes - offset) * MINUTE_MS;
};

export const formatMinutes = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The light by name once it has one, and until then how high the sun is. */
export const describeSun = ({ altitude }: SunPosition): string => {
  const light = lightAt(altitude);

  return light === LIGHTS[0] ? `Sun ${Math.round(altitude)}° up` : light.name;
};
