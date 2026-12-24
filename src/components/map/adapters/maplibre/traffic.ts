import { compileProgram } from "./shaderProgram";
import type { GlMap } from "./engine";
import type { MotionScene } from "./motionCanvas";

/** Below this a region's roads are too close together for anything to run along. */
export const TRAFFIC_ZOOM = 9.5;
/** Nor do the lanes earn theirs until there are few enough to leave the names alone. */
const LANE_ZOOM = 15.5;

const WEIGHT: Record<string, number> = { motorway: 3, trunk: 2.4, primary: 2, secondary: 1.4 };
const LANE_WEIGHT = 0.8;

const VERTEX = `#version 300 es
uniform mat4 matrix;
uniform float scale; // CSS pixels to the unit the roads were measured in
uniform float girth;
in vec2 position;
in vec2 normal;
in vec4 road; // which side, how far along, a number of its own, and its weight
in float whole; // how long the road is
out float across;
out float along;
flat out float own;
flat out float extent;
flat out float weight;
void main() {
  float reach = (5.0 + 2.5 * road.w) * girth;
  across = road.x * reach;
  along = road.y * scale;
  own = road.z;
  weight = road.w;
  extent = whole * scale;
  gl_Position = matrix * vec4(position + normal * across / scale, 0.0, 1.0);
}`;
// Two trails to a road, running opposite ways, each a hot head and a long tail.
const FRAGMENT = `#version 300 es
precision highp float;
uniform float time;
uniform float opacity;
uniform float girth;
in float across;
in float along;
flat in float own;
flat in float extent;
flat in float weight;
out vec4 colour;
vec2 trail(float place) {
  float f = fract(place);
  float front = smoothstep(1.0, 0.985, f);
  return vec2(pow(f, 7.0), pow(f, 34.0)) * front;
}
void main() {
  float gap = 260.0 + 220.0 * own;
  float run = time * (48.0 + 34.0 * weight);
  // A trail's head is where the fraction reaches one, so each runs its own way.
  vec2 pulse = trail(own * 7.0 + (along - run) / gap) + trail(own * 3.0 - (along + run * 0.9) / gap);
  float a = abs(across) / girth;
  float core = exp(-a * a / (0.35 + weight * 0.3));
  float halo = exp(-a * a / (5.0 + weight * 5.0));
  float breath = 0.5 + 0.5 * sin(time * 1.6 + own * 20.0);
  vec3 tube = mix(vec3(0.25, 0.9, 1.0), vec3(1.0, 0.3, 0.8), step(2.2, weight));
  vec3 c = tube * halo * (pulse.x * 0.6 + breath * 0.08) + mix(tube, vec3(1.0), 0.8) * core * pulse.y;
  // The through roads are the show; a lit side street only competes with its name.
  c *= mix(0.35, 1.0, smoothstep(0.8, 2.0, weight));
  // It comes up out of one end of the road and sinks into the other.
  c *= opacity * smoothstep(0.0, 26.0, along) * smoothstep(0.0, 26.0, extent - along);
  colour = vec4(min(c, 1.0), clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0));
}`;

type Position = number[];
export type RoadLine = { line: Position[]; weight: number };

const FLOATS = 9;
/** A bend sharper than this is cut across, or its corner runs off to a spike. */
const MITRE_LIMIT = 2;

const mercator = ([lng, lat]: Position): [number, number] => [
  (lng! + 180) / 360,
  0.5 - Math.log(Math.tan(Math.PI / 4 + (lat! * Math.PI) / 360)) / (2 * Math.PI),
];

/** Steady for a road wherever it is met, so nothing jumps when it is traced again. */
const numberOf = ([lng, lat]: Position): number => {
  const mixed = Math.sin(lng! * 12_989.8 + lat! * 78_233) * 43_758.5453;
  return mixed - Math.floor(mixed);
};

const nameOf = (position: Position): string => position.join();

/** Which way a road is heading as it leaves its last point. */
const headingAt = (line: Position[]): [number, number] => {
  const [a, b] = [line.at(-2)!, line.at(-1)!];
  const [x, y] = [b[0]! - a[0]!, b[1]! - a[1]!];
  const length = Math.hypot(x, y) || 1;
  return [x / length, y / length];
};

/** The cosine of the sharpest turn that is still the same road. */
const SAME_ROAD = 0.6;

/**
 * Roads as they are driven. The map holds each in short pieces, cut wherever a
 * lane or a speed limit changes, and a light would stop at every one.
 */
export const joinRoads = (roads: RoadLine[]): RoadLine[] => {
  const met = new Set<string>();
  const pieces = roads.filter(({ line, weight }) => {
    // One that crosses a tile's edge is handed over once for each tile.
    const key = `${weight}|${nameOf(line[0]!)}|${nameOf(line.at(-1)!)}|${line.length}`;
    if (line.length < 2 || met.has(key)) return false;
    met.add(key);
    return true;
  });
  const byEnd = new Map<string, RoadLine[]>();
  for (const piece of pieces) {
    for (const end of [piece.line[0]!, piece.line.at(-1)!]) {
      const key = `${piece.weight}|${nameOf(end)}`;
      byEnd.set(key, [...(byEnd.get(key) ?? []), piece]);
    }
  }

  const used = new Set<RoadLine>();
  const extend = (line: Position[], weight: number): Position[] => {
    const whole = [...line];
    for (;;) {
      const end = nameOf(whole.at(-1)!);
      const [x, y] = headingAt(whole);
      let next: { piece: RoadLine; line: Position[]; straightness: number } | null = null;
      for (const piece of byEnd.get(`${weight}|${end}`) ?? []) {
        if (used.has(piece)) continue;
        const onward = nameOf(piece.line[0]!) === end ? piece.line : [...piece.line].reverse();
        const [backX, backY] = headingAt([onward[1]!, onward[0]!]);
        const straightness = -(x * backX + y * backY);
        if (straightness > (next?.straightness ?? SAME_ROAD)) {
          next = { piece, line: onward, straightness };
        }
      }
      if (!next) return whole;
      used.add(next.piece);
      whole.push(...next.line.slice(1));
    }
  };

  return pieces.flatMap((piece) => {
    if (used.has(piece)) return [];
    used.add(piece);
    const { line, weight } = piece;
    return [{ line: extend(extend(line, weight).reverse(), weight), weight }];
  });
};

/** Each road as a ribbon of triangles that knows how far along itself it is. */
export const traceRoads = (roads: RoadLine[], origin: [number, number]): Float32Array => {
  const into: number[] = [];

  for (const { line, weight } of roads) {
    const points = line
      .map(mercator)
      .filter(([x, y], at, all) => at === 0 || x !== all[at - 1]![0] || y !== all[at - 1]![1]);
    if (points.length < 2) continue;

    const normals = points.slice(1).map(([x, y], at): [number, number] => {
      const [fromX, fromY] = points[at]!;
      const length = Math.hypot(x - fromX, y - fromY);
      return [(fromY - y) / length, (x - fromX) / length];
    });
    // Where two stretches meet they share a corner, so that a bend has no gap.
    const mitres = points.map((_, at): [number, number] => {
      const before = normals[at - 1] ?? normals[at]!;
      const after = normals[at] ?? before;
      const [x, y] = [before[0] + after[0], before[1] + after[1]];
      const square = x * x + y * y;
      if (square < 0.01) return after;
      const stretch = Math.min(2 / square, MITRE_LIMIT / Math.sqrt(square));
      return [x * stretch, y * stretch];
    });

    const own = numberOf(line[0]!);
    const whole = normals.reduce(
      (sum, _, at) =>
        sum + Math.hypot(points[at + 1]![0] - points[at]![0], points[at + 1]![1] - points[at]![1]),
      0,
    );
    let along = 0;
    for (let at = 0; at + 1 < points.length; at += 1) {
      const end =
        along +
        Math.hypot(points[at + 1]![0] - points[at]![0], points[at + 1]![1] - points[at]![1]);
      for (const [step, side] of [
        [0, -1],
        [0, 1],
        [1, -1],
        [1, -1],
        [0, 1],
        [1, 1],
      ] as const) {
        const [x, y] = points[at + step]!;
        const [nx, ny] = mitres[at + step]!;
        into.push(
          x - origin[0],
          y - origin[1],
          nx,
          ny,
          side,
          step ? end : along,
          own,
          weight,
          whole,
        );
      }
      along = end;
    }
  }

  return Float32Array.from(into);
};

/** Light running along the roads of the layers it is given. */
export const createTraffic = (map: GlMap, layers: string[]): MotionScene => {
  let program: WebGLProgram;
  let buffer: WebGLBuffer;
  let geometry: WebGLVertexArrayObject;
  let origin: [number, number] = [0, 0];
  let pending: Float32Array | null = null;
  let vertices = 0;

  return {
    followsMap: true,
    start: (context) => {
      program = compileProgram(context, VERTEX, FRAGMENT);
      buffer = context.createBuffer();
      geometry = context.createVertexArray();
      context.bindVertexArray(geometry);
      context.bindBuffer(context.ARRAY_BUFFER, buffer);
      let offset = 0;
      for (const [name, count] of [
        ["position", 2],
        ["normal", 2],
        ["road", 4],
        ["whole", 1],
      ] as const) {
        const location = context.getAttribLocation(program, name);
        context.enableVertexAttribArray(location);
        context.vertexAttribPointer(location, count, context.FLOAT, false, FLOATS * 4, offset);
        offset += count * 4;
      }
    },
    settle: () => {
      if (map.getZoom() < TRAFFIC_ZOOM) return;
      const lanes = map.getZoom() >= LANE_ZOOM;
      const roads = map
        .queryRenderedFeatures({ layers })
        .flatMap(({ geometry: shape, properties }) => {
          const weight = WEIGHT[properties.class as string] ?? LANE_WEIGHT;
          if (weight === LANE_WEIGHT && !lanes) return [];
          const lines =
            shape.type === "LineString"
              ? [shape.coordinates]
              : shape.type === "MultiLineString"
                ? shape.coordinates
                : [];
          return lines.map((line): RoadLine => ({ line, weight }));
        });
      const { lng, lat } = map.getCenter();
      origin = mercator([lng, lat]);
      pending = traceRoads(joinRoads(roads), origin);
    },
    draw: (context, { matrix: world, time }) => {
      if (pending) {
        context.bindBuffer(context.ARRAY_BUFFER, buffer);
        context.bufferData(context.ARRAY_BUFFER, pending, context.STATIC_DRAW);
        vertices = pending.length / FLOATS;
        pending = null;
      }
      const opacity = Math.max(0, Math.min(1, map.getZoom() - TRAFFIC_ZOOM));
      if (!vertices || !world || opacity === 0) return;

      // Taken to the origin the roads were traced from; see `buildingShadows`.
      const matrix = Float32Array.from(world);
      for (let row = 0; row < 4; row += 1) {
        matrix[12 + row] = world[row]! * origin[0] + world[4 + row]! * origin[1] + world[12 + row]!;
      }
      const uniform = (name: string) => context.getUniformLocation(program, name);
      context.useProgram(program);
      context.uniformMatrix4fv(uniform("matrix"), false, matrix);
      context.uniform1f(uniform("scale"), 512 * 2 ** map.getZoom());
      // Roads are drawn finer from further off, and so is what runs along them.
      context.uniform1f(uniform("girth"), Math.max(0.55, Math.min(1.2, (map.getZoom() - 7) / 6)));
      context.uniform1f(uniform("time"), time);
      context.uniform1f(uniform("opacity"), opacity);
      context.enable(context.BLEND);
      context.blendFunc(context.ONE, context.ONE);
      context.bindVertexArray(geometry);
      context.drawArrays(context.TRIANGLES, 0, vertices);
    },
  };
};
