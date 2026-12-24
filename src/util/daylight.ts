/**
 * The kinds of light a day passes through, as photographers divide it.
 *
 * One list for everything that shows them: the bands across the world, the
 * strip behind the slider and the words beside it cannot then disagree.
 */
import { sunPositionAt } from "./sunPosition";

export type Light = {
  name: string;
  /** The sun's altitude, in degrees, down to which this light lasts. */
  downTo: number;
  colour: string;
  /** How heavily it lies over a map that is drawn in daylight. */
  weight: number;
};

export const GOLDEN_HOUR = "Golden hour";
export const BLUE_HOUR = "Blue hour";

export const LIGHTS: readonly Light[] = [
  { name: "Daylight", downTo: 6, colour: "#9fd0ea", weight: 0 },
  { name: GOLDEN_HOUR, downTo: -4, colour: "#f2a23a", weight: 0.5 },
  { name: BLUE_HOUR, downTo: -6, colour: "#3d74dd", weight: 0.62 },
  { name: "Nautical twilight", downTo: -12, colour: "#3a4a99", weight: 0.56 },
  { name: "Astronomical twilight", downTo: -18, colour: "#29306a", weight: 0.6 },
  { name: "Night", downTo: -90, colour: "#141939", weight: 0.66 },
];

export const lightAt = (altitude: number): Light =>
  LIGHTS.find(({ downTo }) => altitude >= downTo) ?? LIGHTS.at(-1)!;

const MINUTE_MS = 60_000;
export const DAY_MINUTES = 24 * 60;
/** The sun's upper edge touches the horizon here, refraction included. */
const HORIZON = -0.833;

export type Spell = { light: Light; from: number; to: number };
export type Daylight = {
  /** Each light in turn, in minutes after midnight. */
  spells: Spell[];
  rise: number | null;
  set: number | null;
  /** The minute the sun stands highest. */
  noon: number;
};

export const daylightOf = (midnight: number, place: { lng: number; lat: number }): Daylight => {
  const spells: Spell[] = [];
  let rise: number | null = null;
  let set: number | null = null;
  let noon = 0;
  let highest = -90;
  let previous: number | null = null;

  for (let minute = 0; minute < DAY_MINUTES; minute += 1) {
    const { altitude } = sunPositionAt(midnight + minute * MINUTE_MS, place);
    const light = lightAt(altitude);
    const current = spells.at(-1);
    if (current?.light === light) {
      current.to = minute + 1;
    } else {
      spells.push({ light, from: minute, to: minute + 1 });
    }
    if (previous !== null && previous < HORIZON && altitude >= HORIZON) rise ??= minute;
    if (previous !== null && previous >= HORIZON && altitude < HORIZON) set = minute;
    if (altitude > highest) {
      highest = altitude;
      noon = minute;
    }
    previous = altitude;
  }

  return { spells, rise, set, noon };
};

/** The day as a strip, midnight to midnight, in the colours of its light. */
export const daylightStrip = (spells: readonly Spell[]): string =>
  `linear-gradient(90deg, ${spells
    .map(({ light, from, to }) => {
      const [start, end] = [from, to].map((at) => ((at / DAY_MINUTES) * 100).toFixed(2));
      return `${light.colour} ${start}% ${end}%`;
    })
    .join(", ")})`;

/** The golden and blue hours of the half of the day that `minutes` falls in. */
export const hoursNear = ({ spells, noon }: Daylight, minutes: number): Spell[] => {
  const isMorning = minutes < noon;
  const nearest = [GOLDEN_HOUR, BLUE_HOUR].flatMap((name) => {
    const all = spells.filter(({ light }) => light.name === name);
    const spell = isMorning ? all[0] : all.at(-1);
    return spell ? [spell] : [];
  });

  return nearest.sort((a, b) => a.from - b.from);
};
