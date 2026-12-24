import { pointBeneathSun, sunPositionAt } from "./sunPosition";

const GREENWICH = { lng: 0, lat: 51.48 };

describe("sunPositionAt", () => {
  it("stands due south at noon, as high as the season allows", () => {
    const solstice = sunPositionAt(Date.UTC(2024, 5, 20, 12, 2), GREENWICH);
    expect(solstice.altitude).toBeCloseTo(90 - 51.48 + 23.44, 0);
    expect(Math.abs(solstice.azimuth - 180)).toBeLessThan(1);
  });

  it("rises in the east and sets in the west at an equinox", () => {
    const equator = { lng: 0, lat: 0 };
    const morning = sunPositionAt(Date.UTC(2024, 2, 20, 7), equator);
    const evening = sunPositionAt(Date.UTC(2024, 2, 20, 17), equator);
    expect(Math.abs(morning.azimuth - 90)).toBeLessThan(2);
    expect(Math.abs(evening.azimuth - 270)).toBeLessThan(2);
    expect(morning.altitude).toBeGreaterThan(0);
  });

  it("is below the horizon at midnight", () => {
    expect(sunPositionAt(Date.UTC(2024, 11, 21), GREENWICH).altitude).toBeLessThan(-55);
  });
});

describe("pointBeneathSun", () => {
  it.each([Date.UTC(2024, 5, 21, 3), Date.UTC(2024, 11, 21, 21), Date.UTC(2026, 2, 20, 12)])(
    "is where the sun is overhead at %s",
    (instant) => {
      const beneath = pointBeneathSun(instant);
      expect(Math.abs(beneath.lng)).toBeLessThanOrEqual(180);
      expect(sunPositionAt(instant, beneath).altitude).toBeCloseTo(90, 3);
    },
  );
});
