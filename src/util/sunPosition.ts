/**
 * Where the sun is, for a moment and a place.
 *
 * The low-precision solar position from the Astronomical Almanac: good to about
 * a hundredth of a degree for decades either side of 2000, which is far finer
 * than a shadow on a map can show.
 */

const RADIANS = Math.PI / 180;
const DAY_MS = 86_400_000;
/** Midday on 1 January 2000, the epoch the almanac's terms count from. */
const J2000_MS = Date.UTC(2000, 0, 1, 12);

export type SunPosition = {
  /** Degrees above the horizon; negative once it has set. */
  altitude: number;
  /** Degrees clockwise from north. */
  azimuth: number;
};

const degrees = (value: number): number => ((value % 360) + 360) % 360;

const solarCoordinates = (instant: number) => {
  const days = (instant - J2000_MS) / DAY_MS;
  const meanLongitude = 280.46 + 0.9856474 * days;
  const anomaly = (357.528 + 0.9856003 * days) * RADIANS;
  const longitude =
    (meanLongitude + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RADIANS;
  const tilt = (23.439 - 0.0000004 * days) * RADIANS;

  return {
    declination: Math.asin(Math.sin(tilt) * Math.sin(longitude)),
    rightAscension: Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude)),
    /** Greenwich's sidereal time, in degrees. */
    sidereal: 280.46062 + 360.98564737 * days,
  };
};

export const sunPositionAt = (
  instant: number,
  { lng, lat }: { lng: number; lat: number },
): SunPosition => {
  const { declination, rightAscension, sidereal } = solarCoordinates(instant);
  const hour = (sidereal + lng) * RADIANS - rightAscension;
  const latitude = lat * RADIANS;
  const altitude = Math.asin(
    Math.sin(latitude) * Math.sin(declination) +
      Math.cos(latitude) * Math.cos(declination) * Math.cos(hour),
  );
  const azimuth = Math.atan2(
    -Math.sin(hour) * Math.cos(declination),
    Math.sin(declination) * Math.cos(latitude) -
      Math.cos(declination) * Math.sin(latitude) * Math.cos(hour),
  );

  return { altitude: altitude / RADIANS, azimuth: degrees(azimuth / RADIANS) };
};

/** The point on the ground the sun stands directly over. */
export const pointBeneathSun = (instant: number): { lng: number; lat: number } => {
  const { declination, rightAscension, sidereal } = solarCoordinates(instant);

  return {
    lng: degrees(rightAscension / RADIANS - sidereal + 180) - 180,
    lat: declination / RADIANS,
  };
};
