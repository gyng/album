// The ink a printed map is made of.
//
// `fill-pattern` and `background-pattern` take an image out of a sprite, and a
// sprite is the one thing a composed style cannot compose — so the patterns are
// generated here as pixels: dot screens, paper grain, scanlines, hatching.
//
// Every pattern is one tone at some alpha over transparency, never a colour.
// That is what makes them reusable: the colour comes from the fill underneath,
// and the pattern only darkens or lightens it, so one dot screen serves an
// ochre tourist print and a green phosphor terminal alike. Black is the default
// because most of them are ink; a blueprint's grid is the exception, and white
// lines on cyanotype are the whole look.

/** A deterministic bit of noise: a build that runs twice writes the same grain. */
const noise = (seed) => {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
};

const transparent = (size) => new Uint8ClampedArray(size * size * 4);

const setPixel = (pixels, size, x, y, alpha, tone = 0) => {
  const offset = (y * size + x) * 4;
  // One tone at the given alpha; the fill beneath supplies the colour.
  pixels[offset] = tone;
  pixels[offset + 1] = tone;
  pixels[offset + 2] = tone;
  pixels[offset + 3] = Math.round(clamp(alpha) * 255);
};

const clamp = (value) => Math.min(1, Math.max(0, value));

/** A dot screen: one round dot per tile, the size of the dot being the tone. */
const dotScreen = ({ size = 8, radius = 2, alpha = 1 } = {}) => {
  const pixels = transparent(size);
  const centre = (size - 1) / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.hypot(x - centre, y - centre);
      // A pixel of feathering, so the dot does not alias into a square.
      const coverage = clamp(radius + 0.5 - distance);
      if (coverage > 0) {
        setPixel(pixels, size, x, y, coverage * alpha);
      }
    }
  }

  return { size, pixels };
};

/** Paper grain: speckle, dense and faint. */
const grain = ({ size = 16, alpha = 0.14, seed = 20260804 } = {}) => {
  const pixels = transparent(size);
  const random = noise(seed);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      setPixel(pixels, size, x, y, random() * alpha);
    }
  }

  return { size, pixels };
};

/** Scanlines: every other row darkened, the way a phosphor tube is drawn. */
const scanlines = ({ size = 4, alpha = 0.5, lineHeight = 1 } = {}) => {
  const pixels = transparent(size);

  for (let y = 0; y < size; y += 1) {
    if (y % (lineHeight * 2) < lineHeight) {
      for (let x = 0; x < size; x += 1) {
        setPixel(pixels, size, x, y, alpha);
      }
    }
  }

  return { size, pixels };
};

/**
 * A drawing grid: the ruled paper a plan is drafted on.
 *
 * White rather than black, because on cyanotype the grid is what the light got
 * through, and a dark grid on blue reads as dirt.
 */
const grid = ({ size = 24, alpha = 0.5, tone = 255 } = {}) => {
  const pixels = transparent(size);

  // One cell: the top edge and the left edge. Tiled, those are the rules.
  for (let along = 0; along < size; along += 1) {
    setPixel(pixels, size, along, 0, alpha, tone);
    setPixel(pixels, size, 0, along, alpha, tone);
  }

  return { size, pixels };
};

/** Diagonal hatching, for a coastline that looks engraved rather than filled. */
const hatch = ({ size = 8, alpha = 0.5, spacing = 4 } = {}) => {
  const pixels = transparent(size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if ((x + y) % spacing === 0) {
        setPixel(pixels, size, x, y, alpha);
      }
    }
  }

  return { size, pixels };
};

/** Coverage of a stroke at a point: how near it passes, feathered by a pixel. */
const strokeCoverage = (px, py, points, halfWidth) => {
  let nearest = Infinity;
  for (let i = 1; i < points.length; i += 1) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const [dx, dy] = [bx - ax, by - ay];
    const along = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
    nearest = Math.min(nearest, Math.hypot(px - ax - along * dx, py - ay - along * dy));
  }
  return clamp(halfWidth + 0.5 - nearest);
};

/**
 * Strokes on a tile, wrapped round its edges so the join does not show.
 *
 * Drawn at twice the density: a line of a point or two is soft on a phone or a
 * tablet at one pixel to one.
 */
const strokes = ({ size, lines, width = 2, alpha = 1, tone = 0 }) => {
  const pixels = transparent(size);
  const wraps = [-size, 0, size];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let coverage = 0;
      for (const points of lines) {
        for (const wx of wraps) {
          for (const wy of wraps) {
            coverage = Math.max(coverage, strokeCoverage(x + wx, y + wy, points, width / 2));
          }
        }
      }
      if (coverage > 0) setPixel(pixels, size, x, y, coverage * alpha, tone);
    }
  }

  return { size, pixels, pixelRatio: 2 };
};

/** Short bent worms lying every way, after the Bacterio laminate of 1978. */
const squiggle = () =>
  strokes({
    size: 56,
    width: 2.2,
    lines: [
      [9, 9, 0.4],
      [30, 7, 1.9],
      [48, 16, 0.1],
      [18, 26, 2.4],
      [38, 31, 0.9],
      [9, 43, 1.3],
      [27, 49, 0.2],
      [48, 47, 2.2],
    ].map(([x, y, turn]) =>
      Array.from({ length: 9 }, (_, i) => {
        const along = (i / 8) * 10 - 5;
        const across = 2 * Math.sin((along / 5) * Math.PI);
        return [
          x + along * Math.cos(turn) - across * Math.sin(turn),
          y + along * Math.sin(turn) + across * Math.cos(turn),
        ];
      }),
    ),
  });

const zigzag = () =>
  strokes({
    size: 48,
    width: 2.4,
    tone: 255,
    lines: [12, 36].map((y) => [0, 1, 2, 3, 4].map((i) => [i * 12, y + (i % 2 ? -4 : 4)])),
  });

/** The leafy and the pointed tree a survey sheet stamps across its woods. */
const trees = () =>
  strokes({
    size: 44,
    width: 1.5,
    alpha: 0.6,
    lines: [
      [8, 9, false],
      [30, 6, true],
      [19, 22, true],
      [38, 27, false],
      [7, 35, true],
      [28, 38, false],
    ].flatMap(([x, y, pointed]) =>
      pointed
        ? [
            [
              [x, y - 5],
              [x - 3.6, y + 2],
              [x + 3.6, y + 2],
              [x, y - 5],
            ],
            [
              [x, y + 2],
              [x, y + 5],
            ],
          ]
        : [
            Array.from({ length: 13 }, (_, i) => [
              x + 3.4 * Math.cos((i / 6) * Math.PI),
              y - 1 + 3.4 * Math.sin((i / 6) * Math.PI),
            ]),
            [
              [x, y + 2.4],
              [x, y + 6],
            ],
          ],
    ),
  });

const stripe = () =>
  strokes({
    size: 12,
    width: 2.6,
    lines: [
      [
        [0, 12],
        [12, 0],
      ],
      [
        [-6, 12],
        [6, 0],
      ],
      [
        [6, 12],
        [18, 0],
      ],
    ],
  });

const checker = ({ size = 12 } = {}) => {
  const pixels = transparent(size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (x < size / 2 === y < size / 2) setPixel(pixels, size, x, y, 1);
    }
  }
  return { size, pixels, pixelRatio: 2 };
};

/**
 * Every pattern a composed style can name.
 *
 * Two dot screens rather than one: a tone is the size of its dot, so a coarse
 * screen reads as a shaded area and a fine one as paper.
 */
const PATTERNS = {
  "dot-coarse": () => dotScreen({ size: 8, radius: 2.2, alpha: 0.55 }),
  "dot-fine": () => dotScreen({ size: 6, radius: 1, alpha: 0.35 }),
  "dot-faint": () => dotScreen({ size: 10, radius: 1, alpha: 0.22 }),
  grain: () => grain({}),
  scanline: () => scanlines({}),
  "scanline-soft": () => scanlines({ size: 6, alpha: 0.28, lineHeight: 2 }),
  hatch: () => hatch({}),
  grid: () => grid({ size: 24, alpha: 0.55 }),
  "grid-fine": () => grid({ size: 8, alpha: 0.35 }),
  squiggle,
  zigzag,
  stripe,
  checker,
  trees,
  polka: () => ({ ...dotScreen({ size: 10, radius: 2.4 }), pixelRatio: 2 }),
};

/**
 * Lays the patterns out side by side and writes the index MapLibre reads.
 *
 * @returns {{ width: number, height: number, pixels: Uint8ClampedArray, index: object }}
 */
const buildPatternSheet = (patterns = PATTERNS) => {
  const drawn = Object.entries(patterns).map(([name, make]) => [name, make()]);
  const width = drawn.reduce((total, [, pattern]) => total + pattern.size, 0);
  const height = drawn.reduce((tallest, [, pattern]) => Math.max(tallest, pattern.size), 0);
  const sheet = new Uint8ClampedArray(width * height * 4);
  const index = {};

  let x = 0;
  for (const [name, pattern] of drawn) {
    for (let row = 0; row < pattern.size; row += 1) {
      for (let column = 0; column < pattern.size; column += 1) {
        const from = (row * pattern.size + column) * 4;
        const to = (row * width + x + column) * 4;
        sheet.set(pattern.pixels.subarray(from, from + 4), to);
      }
    }

    index[name] = {
      x,
      y: 0,
      width: pattern.size,
      height: pattern.size,
      pixelRatio: pattern.pixelRatio ?? 1,
    };
    x += pattern.size;
  }

  return { width, height, pixels: sheet, index };
};

module.exports = { PATTERNS, buildPatternSheet, dotScreen, grain, grid, scanlines, hatch };
