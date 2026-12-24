import { BLUE_HOUR, daylightOf, daylightStrip, GOLDEN_HOUR, hoursNear, lightAt } from "./daylight";

const TOKYO = { lng: 139.77, lat: 35.68 };
// 1 January 2024: sunrise 06:51, sunset 16:38 Japan time.
const tokyo = daylightOf(Date.UTC(2024, 0, 1) - 9 * 3_600_000, TOKYO);

it("divides the light where photographers do", () => {
  expect([20, 6, 5, -3, -5, -10, -15, -40].map((altitude) => lightAt(altitude).name)).toEqual([
    "Daylight",
    "Daylight",
    GOLDEN_HOUR,
    GOLDEN_HOUR,
    BLUE_HOUR,
    "Nautical twilight",
    "Astronomical twilight",
    "Night",
  ]);
});

describe("daylightOf", () => {
  it("matches Tokyo's published sunrise and sunset", () => {
    expect(Math.abs(tokyo.rise! - (6 * 60 + 51))).toBeLessThanOrEqual(2);
    expect(Math.abs(tokyo.set! - (16 * 60 + 38))).toBeLessThanOrEqual(2);
  });

  it("accounts for every minute of the day", () => {
    expect(tokyo.spells[0]!.from).toBe(0);
    expect(tokyo.spells.at(-1)!.to).toBe(1440);
    tokyo.spells.slice(1).forEach(({ from }, index) => expect(from).toBe(tokyo.spells[index]!.to));
    expect(daylightStrip(tokyo.spells)).toContain("#f2a23a");
  });

  it("has neither where the sun does not set", () => {
    const { rise, set } = daylightOf(Date.UTC(2024, 5, 21), { lng: 20, lat: 78 });
    expect([rise, set]).toEqual([null, null]);
  });
});

it("gives the hours of the half of the day being looked at, in order", () => {
  const morning = hoursNear(tokyo, 8 * 60);
  expect(morning.map(({ light }) => light.name)).toEqual([BLUE_HOUR, GOLDEN_HOUR]);
  expect(morning[1]!.to).toBeGreaterThan(tokyo.rise!);
  const evening = hoursNear(tokyo, 15 * 60);
  expect(evening.map(({ light }) => light.name)).toEqual([GOLDEN_HOUR, BLUE_HOUR]);
  expect(evening[0]!.from).toBeLessThan(tokyo.set!);
  // A winter in the far north never climbs out of the dark.
  expect(hoursNear(daylightOf(Date.UTC(2024, 11, 21), { lng: 20, lat: 85 }), 600)).toEqual([]);
});
