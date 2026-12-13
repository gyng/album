import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { incrementBuildCounter } from "./buildTiming";

// Cache only deterministic numerical work. Labels, atlas slots, UMAP and
// other display metadata are joined from the current build afterwards.
export function cachedEmbeddingCalculation<T>(
  kind: "neighbours" | "cloud",
  vectors: readonly number[][],
  context: unknown,
  calculate: () => T,
  directory = process.env.NODE_ENV === "production"
    ? path.resolve("../.cache/embedding-analysis")
    : null,
): T {
  if (!directory) return calculate();
  const file = path.join(directory, kind + ".json");
  const hash = createHash("sha256");
  try {
    hash.update(fs.readFileSync("util/computeEmbeddingStats.ts"));
    hash.update(fs.readFileSync("util/embeddingSpace.ts"));
    hash.update(fs.readFileSync("util/semanticClusters.ts"));
  } catch {
    return calculate();
  }
  // Preserve exact component precision and row boundaries without converting
  // over a million floating-point numbers into decimal strings.
  hash.update(JSON.stringify(context));
  for (const vector of vectors) {
    hash.update(String(vector.length) + ":");
    hash.update(Float64Array.from(vector));
  }
  const key = hash.digest("hex");
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    if (saved?.key === key && saved.value != null) {
      incrementBuildCounter("stats." + kind + ".cacheHits");
      return saved.value;
    }
  } catch {
    // Cold or incomplete cache.
  }
  const value = calculate();
  const temporary = file + ".tmp-" + randomUUID();
  try {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify({ key, value }), { mode: 0o600 });
    fs.renameSync(temporary, file);
  } catch (error) {
    console.warn("Could not cache embedding calculations", error);
  }
  return value;
}
