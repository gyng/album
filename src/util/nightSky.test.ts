import { compassPoint, eclipsesOn, skyFrom } from "./nightSky";

const LONDON = { lng: -0.12, lat: 51.5 };
const SYDNEY = { lng: 151.2, lat: -33.87 };
const names = (instant: number, place: { lng: number; lat: number }) =>
  skyFrom(instant, place).sights.map(({ name }) => name);

describe("skyFrom", () => {
  it("finds Jupiter and Saturn low in the south-west at their meeting in 2020", () => {
    const { sights, afterDark } = skyFrom(Date.UTC(2020, 11, 21, 17), LONDON);
    expect(afterDark).toBe(false);
    for (const name of ["Jupiter", "Saturn"]) {
      const planet = sights.find((sight) => sight.name === name)!;
      expect(compassPoint(planet.azimuth)).toBe("SW");
      expect(planet.altitude).toBeLessThan(15);
    }
  });

  it("looks ahead to nightfall while the sun is up", () => {
    const noon = Date.UTC(2024, 0, 15, 12);
    const { when, afterDark, sights } = skyFrom(noon, LONDON);
    expect(afterDark).toBe(true);
    // Sunset was 16:20 that day.
    expect(new Date(when).getUTCHours()).toBe(17);
    expect(sights.map(({ name }) => name)).toContain("Jupiter");
  });

  it("says how much of the Moon is lit", () => {
    // Full at 01:28 UTC.
    const moon = skyFrom(Date.UTC(2026, 11, 24, 1), LONDON).sights.find(({ name }) =>
      name.includes("Moon"),
    )!;
    expect(moon.name).toBe("Full Moon");
  });

  it("shows each hemisphere its own stars", () => {
    expect(names(Date.UTC(2024, 4, 15, 11), SYDNEY)).toContain("Southern Cross");
    expect(names(Date.UTC(2024, 4, 15, 23), LONDON)).not.toContain("Southern Cross");
    expect(names(Date.UTC(2024, 0, 15, 22), LONDON)).toContain("Orion");
  });

  it("offers the Milky Way only to a sky without a bright Moon", () => {
    expect(names(Date.UTC(2024, 6, 5, 13), SYDNEY)).toContain("Milky Way");
    expect(names(Date.UTC(2024, 6, 21, 13), SYDNEY)).not.toContain("Milky Way");
  });

  it("announces a meteor shower near its peak, where its radiant rises", () => {
    expect(skyFrom(Date.UTC(2024, 7, 12, 22), LONDON).shower).toBe("Perseid meteors");
    expect(skyFrom(Date.UTC(2024, 7, 12, 12), { lng: 170, lat: -60 }).shower).toBeNull();
    expect(skyFrom(Date.UTC(2024, 8, 12, 22), LONDON).shower).toBeNull();
  });
});

describe("eclipsesOn", () => {
  it("finds the eclipse over Dallas, and none the day before", () => {
    const dallas = { lng: -96.8, lat: 32.78 };
    const [eclipse] = eclipsesOn(Date.UTC(2024, 3, 8, 5), dallas);
    expect(eclipse!.name).toBe("Total solar eclipse");
    expect(Math.abs(eclipse!.peak - Date.UTC(2024, 3, 8, 18, 42))).toBeLessThan(3 * 60_000);
    expect(eclipsesOn(Date.UTC(2024, 3, 7, 5), dallas)).toEqual([]);
  });

  it("leaves out a lunar eclipse that happens below the horizon", () => {
    // 14 March 2025, at its height at 06:59 UTC.
    expect(eclipsesOn(Date.UTC(2025, 2, 14), { lng: -96.8, lat: 32.78 })[0]!.name).toBe(
      "Total lunar eclipse",
    );
    expect(eclipsesOn(Date.UTC(2025, 2, 14), { lng: 100, lat: 13.7 })).toEqual([]);
  });
});
