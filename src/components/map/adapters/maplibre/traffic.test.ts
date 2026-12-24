import { joinRoads, traceRoads } from "./traffic";

const road = (line: number[][], weight = 2) => ({ line, weight });

describe("joinRoads", () => {
  it("makes one road of the pieces the map holds it in, whichever way each runs", () => {
    const joined = joinRoads([
      road([
        [0, 0],
        [1, 0],
      ]),
      road([
        [3, 0],
        [2, 0],
      ]),
      road([
        [1, 0],
        [2, 0],
      ]),
    ]);

    expect(joined).toHaveLength(1);
    expect(joined[0]!.line.map(([x]) => x!).sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
  });

  it("carries straight on at a junction", () => {
    const joined = joinRoads([
      road([
        [0, 0],
        [1, 0],
      ]),
      road([
        [1, 0],
        [1, 1],
      ]),
      road([
        [1, 0],
        [2, 0],
      ]),
    ]);

    expect(joined.map(({ line }) => line.length).sort((a, b) => a - b)).toEqual([2, 3]);
    expect(joined.find(({ line }) => line.length === 3)!.line.every(([, y]) => y === 0)).toBe(true);
  });

  it("keeps roads of different weights apart, and one handed over twice once", () => {
    const line = [
      [0, 0],
      [1, 0],
    ];

    expect(
      joinRoads([
        road(line),
        road(line),
        road(
          [
            [1, 0],
            [2, 0],
          ],
          3,
        ),
      ]),
    ).toHaveLength(2);
  });

  it("ends on a road that goes round in a ring", () => {
    const joined = joinRoads([
      road([
        [0, 0],
        [1, 1],
        [2, 0],
      ]),
      road([
        [2, 0],
        [1, -1],
        [0, 0],
      ]),
    ]);

    expect(joined.flatMap(({ line }) => line).length).toBeGreaterThanOrEqual(5);
  });
});

describe("traceRoads", () => {
  const FLOATS = 9;

  it("shares its corners at a bend, so that the ribbon has no gap", () => {
    const traced = traceRoads(
      [
        road([
          [0, 0],
          [0.01, 0],
          [0.01, 0.01],
        ]),
      ],
      [0.5, 0.5],
    );
    const vertex = (at: number) => Array.from(traced.slice(at * FLOATS, at * FLOATS + 5));

    expect(traced).toHaveLength(12 * FLOATS);
    expect(vertex(5)).toEqual(vertex(7)); // the first stretch's last corner, the next's first
  });

  it("draws nothing for a road without length", () => {
    expect(
      traceRoads(
        [
          road([
            [1, 1],
            [1, 1],
          ]),
        ],
        [0, 0],
      ),
    ).toHaveLength(0);
  });
});
