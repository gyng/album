/**
 * The colours of a basemap that is lit rather than fixed.
 *
 * Such a style names four of each on its layers, under `metadata.sun`: at
 * night, in the blue hour, in the golden hour, and by full day. They are read from the
 * document so the palette stays with the cartography that uses it.
 */
export type SunTones = Record<
  string,
  [night: unknown, blue: unknown, golden: unknown, day: unknown]
>;

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

const channels = (colour: string): number[] =>
  [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16));

/** Mixes two values of one shape: colours, numbers, or expressions holding them. */
const mix = (from: unknown, to: unknown, amount: number): unknown => {
  if (typeof from === "number" && typeof to === "number") {
    return from + (to - from) * amount;
  }
  if (typeof from === "string" && typeof to === "string") {
    if (!HEX_COLOUR.test(from) || !HEX_COLOUR.test(to)) return to;
    const end = channels(to);

    return `#${channels(from)
      .map((channel, index) =>
        Math.round(channel + (end[index]! - channel) * amount)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
  }
  if (Array.isArray(from) && Array.isArray(to)) {
    return from.map((item, index) => mix(item, to[index], amount));
  }

  return to;
};

/** The sun's altitude at which each tone is reached whole. */
const REACHED = [-14, -5, 2, 18] as const;
const [NIGHT, , , DAY] = REACHED;

/** Altitudes past either end change nothing, so they need not be told apart. */
export const clampAltitude = (altitude: number): number => Math.max(NIGHT, Math.min(DAY, altitude));

export const toneAt = (altitude: number, tones: SunTones[string]): unknown => {
  const at = clampAltitude(altitude);
  const next = Math.max(
    1,
    REACHED.findIndex((reached) => at <= reached),
  );
  const from = REACHED[next - 1]!;

  return mix(tones[next - 1], tones[next], (at - from) / (REACHED[next]! - from));
};

/** The whole world is on screen below the first, and one place above the second. */
const WORLD_ZOOM = 3;
const PLACE_ZOOM = 5;

/**
 * The altitude to colour the map by. A map of the world is in daylight and in
 * darkness at once, so it keeps its day colours and the night is drawn over it.
 */
export const altitudeForZoom = (altitude: number, zoom: number): number => {
  const local = Math.max(0, Math.min(1, (zoom - WORLD_ZOOM) / (PLACE_ZOOM - WORLD_ZOOM)));

  return DAY + (clampAltitude(altitude) - DAY) * local;
};
