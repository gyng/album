import { readFileSync } from "node:fs";
import path from "node:path";

// Picture cards share --radius-control with buttons. A theme that made it
// "fully round" turned Wander's cards into circles that cut off their captions.
it("keeps every theme's control radius to a control's own height", () => {
  const css = readFileSync(path.join(__dirname, "../styles/globals.css"), "utf8");
  const radii = [...css.matchAll(/--radius-control:\s*(\d+)px/g)].map((match) => Number(match[1]));
  expect(radii.length).toBeGreaterThan(1);
  expect(radii.filter((radius) => radius > 22)).toEqual([]);
});
