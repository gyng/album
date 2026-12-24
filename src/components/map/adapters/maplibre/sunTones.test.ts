import { altitudeForZoom, type SunTones, toneAt } from "./sunTones";

const ground: SunTones[string] = ["#000000", "#0000ff", "#ff8000", "#ffffff"];

describe("toneAt", () => {
  it("reaches each tone whole", () => {
    expect([-40, -5, 2, 70].map((altitude) => toneAt(altitude, ground))).toEqual(ground);
  });

  it("mixes between neighbours", () => {
    expect(toneAt(10, ground)).toBe("#ffc080");
  });

  it("mixes the numbers inside an expression and leaves its words alone", () => {
    const byZoom = (value: number) => ["interpolate", ["linear"], ["zoom"], 5, value];
    expect(toneAt(10, [byZoom(9), byZoom(9), byZoom(0), byZoom(1)])).toEqual(byZoom(0.5));
  });
});

describe("altitudeForZoom", () => {
  it("keeps the world in its day colours and gives a place its own", () => {
    expect(toneAt(altitudeForZoom(-30, 1), ground)).toBe("#ffffff");
    expect(toneAt(altitudeForZoom(-30, 9), ground)).toBe("#000000");
  });
});
