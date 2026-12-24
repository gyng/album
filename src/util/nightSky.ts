/**
 * What there is to see in the sky from a place, at a moment.
 *
 * Only what a reader could find with their own eyes, and only while it stands
 * clear of the rooftops. Loaded on demand: the ephemeris is a large library and
 * nothing but the sun map asks for it.
 */
import {
  Body,
  Equator,
  Horizon,
  Illumination,
  MoonPhase,
  Observer,
  SearchAltitude,
  SearchLocalSolarEclipse,
  SearchLunarEclipse,
} from "astronomy-engine";
import { sunPositionAt } from "./sunPosition";

type Place = { lng: number; lat: number };

export type SkySight = {
  name: string;
  /** Degrees above the horizon. */
  altitude: number;
  /** Degrees clockwise from north. */
  azimuth: number;
};

export type SkyReport = {
  /** The moment described: the one asked about, or nightfall if that is in daylight. */
  when: number;
  afterDark: boolean;
  sights: SkySight[];
  shower: string | null;
};

export type Eclipse = { name: string; peak: number };

const DAY_MS = 86_400_000;

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

export const compassPoint = (azimuth: number): string => COMPASS[Math.round(azimuth / 45) % 8]!;

/** With the sun lower than each of these, the planets show; then the stars; then the faint. */
const PLANETS_SHOW = -6;
const STARS_SHOW = -12;
const FULLY_DARK = -18;

const CLEAR_OF_ROOFTOPS = 8;

const PLANETS = [Body.Venus, Body.Jupiter, Body.Saturn, Body.Mars, Body.Mercury];
/** Fainter than this, a planet is one more star. */
const PLANET_MAGNITUDE = 1.6;

/** Right ascension in hours and declination in degrees, near the middle of each. */
const STAR_GROUPS: Array<{ name: string; ra: number; dec: number }> = [
  { name: "Orion", ra: 5.6, dec: -1.2 },
  { name: "Southern Cross", ra: 12.45, dec: -60 },
  { name: "Pleiades", ra: 3.79, dec: 24.1 },
  { name: "Scorpius", ra: 16.7, dec: -33 },
  { name: "Summer Triangle", ra: 19.9, dec: 31 },
  { name: "Big Dipper", ra: 12.4, dec: 56 },
];
/** High enough for the whole of a constellation to be up. */
const STAR_GROUP_ALTITUDE = 20;

const MILKY_WAY_CORE = { ra: 17.76, dec: -29 };
/** A Moon more lit than this, once risen, washes the Milky Way out. */
const BRIGHT_MOON = 0.35;

/** The yearly showers worth staying out for, by the day of their peak. */
const SHOWERS = [
  { name: "Quadrantid", month: 1, day: 4, within: 1, dec: 50 },
  { name: "Lyrid", month: 4, day: 22, within: 2, dec: 34 },
  { name: "Eta Aquariid", month: 5, day: 6, within: 3, dec: -1 },
  { name: "Perseid", month: 8, day: 12, within: 3, dec: 58 },
  { name: "Orionid", month: 10, day: 21, within: 2, dec: 16 },
  { name: "Leonid", month: 11, day: 17, within: 1, dec: 22 },
  { name: "Geminid", month: 12, day: 14, within: 2, dec: 33 },
];
const RADIANT_ALTITUDE = 20;

const PHASES = [
  "New Moon",
  "Waxing crescent Moon",
  "Half Moon",
  "Waxing gibbous Moon",
  "Full Moon",
  "Waning gibbous Moon",
  "Half Moon",
  "Waning crescent Moon",
] as const;

const lookTo = (date: Date, observer: Observer, body: Body) => {
  const { ra, dec } = Equator(body, date, observer, true, true);
  const { altitude, azimuth } = Horizon(date, observer, ra, dec, "normal");

  return { altitude, azimuth };
};

const showerOn = (instant: number, { lat }: Place): string | null => {
  const year = new Date(instant).getUTCFullYear();
  const shower = SHOWERS.find(
    ({ month, day, within, dec }) =>
      Math.abs(instant - Date.UTC(year, month - 1, day, 12)) <= (within + 0.5) * DAY_MS &&
      90 - Math.abs(lat - dec) >= RADIANT_ALTITUDE,
  );

  return shower ? `${shower.name} meteors` : null;
};

export const skyFrom = (instant: number, place: Place): SkyReport => {
  const observer = new Observer(place.lat, place.lng, 0);
  const isDark = sunPositionAt(instant, place).altitude <= PLANETS_SHOW;
  // Near the poles there is a summer without a nightfall to look ahead to.
  const nightfall = isDark
    ? null
    : (SearchAltitude(Body.Sun, observer, -1, new Date(instant), 1, STARS_SHOW)?.date.getTime() ??
      null);
  const when = nightfall ?? instant;
  const date = new Date(when);
  const sun = nightfall === null ? sunPositionAt(when, place).altitude : STARS_SHOW;
  const sights: SkySight[] = [];

  const moon = lookTo(date, observer, Body.Moon);
  const lit = Illumination(Body.Moon, date).phase_fraction;
  if (moon.altitude > 0 && lit > 0.02) {
    sights.push({ name: PHASES[Math.round(MoonPhase(date) / 45) % 8]!, ...moon });
  }

  if (sun <= PLANETS_SHOW) {
    for (const body of PLANETS) {
      const planet = lookTo(date, observer, body);
      if (
        planet.altitude >= CLEAR_OF_ROOFTOPS &&
        Illumination(body, date).mag <= PLANET_MAGNITUDE
      ) {
        sights.push({ name: body, ...planet });
      }
    }
  }

  if (sun <= FULLY_DARK && (moon.altitude < 0 || lit < BRIGHT_MOON)) {
    const core = Horizon(date, observer, MILKY_WAY_CORE.ra, MILKY_WAY_CORE.dec, "normal");
    if (core.altitude >= CLEAR_OF_ROOFTOPS) {
      sights.push({ name: "Milky Way", altitude: core.altitude, azimuth: core.azimuth });
    }
  }

  if (sun <= STARS_SHOW) {
    for (const { name, ra, dec } of STAR_GROUPS) {
      const { altitude, azimuth } = Horizon(date, observer, ra, dec, "normal");
      if (altitude >= STAR_GROUP_ALTITUDE) sights.push({ name, altitude, azimuth });
    }
  }

  return { when, afterDark: nightfall !== null, sights, shower: showerOn(when, place) };
};

const titled = (kind: string, what: string): string =>
  `${kind[0]!.toUpperCase()}${kind.slice(1)} ${what} eclipse`;

/** The eclipses that can be seen from a place in the day that starts at `midnight`. */
export const eclipsesOn = (midnight: number, place: Place): Eclipse[] => {
  const observer = new Observer(place.lat, place.lng, 0);
  const start = new Date(midnight);
  const isToday = (instant: number) => instant >= midnight && instant < midnight + DAY_MS;
  const found: Eclipse[] = [];

  const solar = SearchLocalSolarEclipse(start, observer);
  const solarPeak = solar.peak.time.date.getTime();
  if (isToday(solarPeak) && solar.peak.altitude > 0) {
    found.push({ name: titled(solar.kind, "solar"), peak: solarPeak });
  }

  const lunar = SearchLunarEclipse(start);
  const lunarPeak = lunar.peak.date.getTime();
  // The outer shadow alone dims the Moon too little to notice.
  if (
    isToday(lunarPeak) &&
    lunar.kind !== "penumbral" &&
    lookTo(lunar.peak.date, observer, Body.Moon).altitude > 0
  ) {
    found.push({ name: titled(lunar.kind, "lunar"), peak: lunarPeak });
  }

  return found;
};
