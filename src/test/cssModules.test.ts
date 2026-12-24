import { globSync, readFileSync } from "node:fs";
import path from "node:path";

/*
 * A class a component names and no stylesheet defines is `undefined` at run
 * time: the element is simply unstyled, and neither the compiler nor the build
 * says so. The same goes for a name left in a `mergeCssModuleStyles` list after
 * its rule has gone.
 */
const root = path.join(__dirname, "..");

const definedClasses = (file: string): Set<string> => {
  // Only selectors: a declaration's value can hold a dot of its own.
  let css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  css = css.replace(/[^{};]*;/g, "");
  return new Set(Array.from(css.matchAll(/\.([a-zA-Z_][\w-]*)/g), (match) => match[1]!));
};

const problemsIn = (file: string): string[] => {
  const source = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const sheets = new Map<string, Set<string>>();
  for (const [, name, relative] of source.matchAll(/import (\w+) from "(\.[^"]+\.module\.css)"/g)) {
    sheets.set(name!, definedClasses(path.resolve(path.dirname(file), relative!)));
  }
  const problems: string[] = [];
  const merge = source.match(
    /const (\w+) = mergeCssModuleStyles\(\s*(\w+),\s*(\w+),\s*\[([^\]]*)\]/,
  );
  if (merge) {
    const [, name, shared, local, list] = merge;
    const listed = Array.from(list!.matchAll(/"([\w-]+)"/g), (match) => match[1]!);
    const own = sheets.get(local!) ?? new Set();
    for (const item of listed) if (!own.has(item)) problems.push(`listed, not defined: ${item}`);
    sheets.set(name!, new Set([...(sheets.get(shared!) ?? []), ...listed]));
  }
  for (const [name, classes] of sheets) {
    for (const [, used] of source.matchAll(new RegExp(`\\b${name}\\.([a-zA-Z_]\\w*)`, "g"))) {
      if (used !== "module" && !classes.has(used!)) problems.push(`${name}.${used}`);
    }
  }
  return problems;
};

it("names no CSS Module class that does not exist", () => {
  const files = globSync("{components,screens}/**/*.tsx", { cwd: root }).filter(
    (file) => !file.endsWith(".test.tsx"),
  );
  expect(files.length).toBeGreaterThan(100);
  const problems = files.flatMap((file) =>
    problemsIn(path.join(root, file)).map((problem) => `${file}: ${problem}`),
  );
  expect(problems).toEqual([]);
});
