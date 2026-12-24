import { describeSun, fromLocalClock, momentOfPhoto, offsetAt, toLocalClock } from "./sunMoment";

const photo = (date: string | null, dateOffset: string | null, decLng = 139.7, decLat = 35.7) => ({
  date,
  dateOffset,
  decLng,
  decLat,
});
const MELBOURNE = { lng: 144.96, lat: -37.81 };

describe("momentOfPhoto", () => {
  it("reads the camera's clock in the photograph's own zone", () => {
    expect(momentOfPhoto(photo("2024-01-01T16:00:00", "+09:00"))).toBe(Date.UTC(2024, 0, 1, 7));
  });

  it("falls back to the longitude's own time", () => {
    expect(momentOfPhoto(photo("2024-01-01T16:00:00", null))).toBe(Date.UTC(2024, 0, 1, 7));
    expect(momentOfPhoto(photo(null, "+09:00"))).toBeNull();
  });
});

describe("offsetAt", () => {
  const winter = Date.UTC(2026, 11, 21);
  const summer = Date.UTC(2026, 5, 21);
  const LONDON = { lng: -0.12, lat: 51.5 };
  const nearby = photo("2023-07-10T12:00:00", "+01:00", LONDON.lng, LONDON.lat);

  it("keeps the clock changes of the zone, whenever its photographs were taken", () => {
    const zones = [
      ["Europe/London", 0, 51.5],
      ["Australia/Melbourne", 145, -37.8],
    ] as Array<[string, number, number]>;
    expect(offsetAt(zones, [nearby], LONDON, winter)).toBe(0);
    expect(offsetAt(zones, [nearby], LONDON, summer)).toBe(60);
    expect(offsetAt(zones, [nearby], MELBOURNE, winter)).toBe(660);
  });

  it("goes by the nearest photograph without a zone, and by longitude without either", () => {
    expect(offsetAt([], [nearby], LONDON, summer)).toBe(60);
    expect(offsetAt([["Not/AZone", 0, 51.5]], [nearby], LONDON, summer)).toBe(60);
    expect(offsetAt([], [nearby], { lng: -74, lat: 40.7 }, summer)).toBe(-300);
  });
});

describe("the local clock", () => {
  it("survives a round trip across midnight", () => {
    const instant = Date.UTC(2024, 0, 1, 20, 30);
    const clock = toLocalClock(instant, 540);
    expect(clock).toEqual({ day: "2024-01-02", minutes: 5 * 60 + 30 });
    expect(fromLocalClock(clock, 540)).toBe(instant);
  });

  it("has nothing to say about an empty date", () => {
    expect(fromLocalClock({ day: "", minutes: 0 }, 0)).toBeNull();
  });
});

it("names the light", () => {
  expect(describeSun({ altitude: 17.6, azimuth: 0 })).toBe("Sun 18° up");
  expect(describeSun({ altitude: 1, azimuth: 0 })).toBe("Golden hour");
  expect(describeSun({ altitude: -40, azimuth: 0 })).toBe("Night");
});
