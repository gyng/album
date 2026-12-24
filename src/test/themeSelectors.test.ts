import { readFileSync } from "node:fs";
import path from "node:path";

// A browser files each rule under the tag, class or id its subject names. A
// subject of `:is(h1, h2)` names none, so the rule is tried against every
// element on every page, whichever theme is on: thirty of them were three
// quarters of the site's selector matching. `h1:where(…), h2:where(…)` is not.
it("starts every theme rule's subject with something a browser can index", () => {
  const css = readFileSync(path.join(__dirname, "../styles/globals.css"), "utf8");
  const offenders = css
    .split("\n")
    .filter(
      (line) => /^:where\(body\.theme-.*\):is\(/.test(line) || /^body:where\(.*\) :/.test(line),
    );
  expect(offenders).toEqual([]);
});
