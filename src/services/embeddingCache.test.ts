import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cachedEmbeddingCalculation } from "./embeddingCache";

it("reuses only calculations for the same ordered vectors, options and places", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "embedding-cache-"));
  try {
    const calculate = jest.fn(() => ({ indices: [1, 0] }));
    const run = (vectors: number[][], places = ["Paris", "London"]) =>
      cachedEmbeddingCalculation("neighbours", vectors, places, calculate, directory);
    const rows = [
      [1, 0],
      [0, 1],
    ];
    expect(run(rows)).toEqual(run(rows));
    expect(calculate).toHaveBeenCalledTimes(1);
    run([...rows].reverse());
    run([
      [0, 1],
      [1 + Number.EPSILON, 0],
    ]);
    run(
      [
        [0, 1],
        [1 + Number.EPSILON, 0],
      ],
      ["London", "Paris"],
    );
    expect(calculate).toHaveBeenCalledTimes(4);
    fs.writeFileSync(path.join(directory, "neighbours.json"), "{");
    expect(run(rows)).toEqual({ indices: [1, 0] });
    expect(calculate).toHaveBeenCalledTimes(5);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
