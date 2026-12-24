import earcut from "earcut";
import { type CustomLayerInterface, gl, type GlMap } from "./engine";
import { compileProgram } from "./shaderProgram";

export const SHADOW_LAYER_ID = "building-shadows";

/** Buildings enter the tiles at z13, but only z14 carries all of them. */
export const SHADOW_ZOOM = 14;
/** A footprint whose height nobody recorded is taken for two storeys. */
const DEFAULT_HEIGHT_METRES = 6;
/** A sun on the horizon casts shadows without end. */
const LONGEST_SHADOW = 9;
/** Below this the sun is fading, and its shadows with it. */
const FULL_STRENGTH_ALTITUDE = 5;
const STRENGTH = 0.5;
/** How long tracing may hold the main thread before it lets a frame through. */
const SLICE_MS = 6;

const RADIANS = Math.PI / 180;

// Every point of a building is pushed along the ground by its own height, so a
// change of sun is one uniform and the geometry is only ever built once.
const CAST_VERTEX = `#version 300 es
precision highp float;
in vec3 position;
uniform mat4 matrix;
uniform vec2 reach;
void main() { gl_Position = matrix * vec4(position.xy + position.z * reach, 0.0, 1.0); }`;
const CAST_FRAGMENT = `#version 300 es
precision mediump float;
out vec4 colour;
void main() { colour = vec4(1.0); }`;
// Shadows are collected whole and then laid down once, or two that overlapped
// would be darker where they met.
const LAY_VERTEX = `#version 300 es
out vec2 at;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
}`;
const LAY_FRAGMENT = `#version 300 es
precision mediump float;
in vec2 at;
uniform sampler2D shadows;
uniform vec4 tint;
out vec4 colour;
void main() { colour = tint * texture(shadows, at).r; }`;

type Ring = number[][];
type Origin = { x: number; y: number; scale: number };

/** The walls and the roof of one building, as triangles of `[x, y, height]`. */
export const traceBuilding = (
  rings: Ring[],
  height: number,
  project: (position: number[]) => [number, number],
  into: number[],
): void => {
  const flat: number[] = [];
  const holes: number[] = [];

  rings.forEach((ring, index) => {
    if (index > 0) holes.push(flat.length / 2);
    const points = ring.map(project);
    for (let at = 0; at < points.length - 1; at += 1) {
      const [ax, ay] = points[at]!;
      const [bx, by] = points[at + 1]!;
      into.push(ax, ay, 0, bx, by, 0, bx, by, height, ax, ay, 0, bx, by, height, ax, ay, height);
    }
    for (const [x, y] of points) flat.push(x, y);
  });
  for (const at of earcut(flat, holes)) into.push(flat[at * 2]!, flat[at * 2 + 1]!, height);
};

export type BuildingShadows = {
  layer: CustomLayerInterface;
  setSun: (sun: { altitude: number; azimuth: number }) => void;
  /** Traces the buildings now in view, a slice at a time. */
  trace: (source: string, sourceLayer: string) => void;
  dispose: () => void;
};

export const createBuildingShadows = (map: GlMap): BuildingShadows => {
  let sun = { altitude: 0, azimuth: 0 };
  let origin: Origin | null = null;
  let vertices = 0;
  let pending: Float32Array | null = null;
  let pendingOrigin: Origin | null = null;
  let frame = 0;

  let context: WebGL2RenderingContext | null = null;
  let castProgram: WebGLProgram;
  let layProgram: WebGLProgram;
  let buffer: WebGLBuffer;
  let geometry: WebGLVertexArrayObject;
  let nothing: WebGLVertexArrayObject;
  let texture: WebGLTexture;
  let target: WebGLFramebuffer;
  let size = { width: 0, height: 0 };

  const strength = (): number =>
    STRENGTH *
    Math.max(0, Math.min(1, sun.altitude / FULL_STRENGTH_ALTITUDE)) *
    Math.max(0, Math.min(1, (map.getZoom() - SHADOW_ZOOM) * 2 + 0.2));

  const upload = (into: WebGL2RenderingContext) => {
    if (!pending) return;
    into.bindVertexArray(geometry);
    into.bindBuffer(into.ARRAY_BUFFER, buffer);
    into.bufferData(into.ARRAY_BUFFER, pending, into.STATIC_DRAW);
    const position = into.getAttribLocation(castProgram, "position");
    into.enableVertexAttribArray(position);
    into.vertexAttribPointer(position, 3, into.FLOAT, false, 0, 0);
    into.bindVertexArray(null);
    vertices = pending.length / 3;
    origin = pendingOrigin;
    pending = null;
  };

  const layer: CustomLayerInterface = {
    id: SHADOW_LAYER_ID,
    type: "custom",
    renderingMode: "2d",
    onAdd: (_, added) => {
      context = added as WebGL2RenderingContext;
      castProgram = compileProgram(context, CAST_VERTEX, CAST_FRAGMENT);
      layProgram = compileProgram(context, LAY_VERTEX, LAY_FRAGMENT);
      buffer = context.createBuffer();
      geometry = context.createVertexArray();
      nothing = context.createVertexArray();
      texture = context.createTexture();
      target = context.createFramebuffer();
    },
    onRemove: () => {
      if (!context) return;
      context.deleteProgram(castProgram);
      context.deleteProgram(layProgram);
      context.deleteBuffer(buffer);
      context.deleteVertexArray(geometry);
      context.deleteVertexArray(nothing);
      context.deleteTexture(texture);
      context.deleteFramebuffer(target);
      context = null;
      vertices = 0;
      size = { width: 0, height: 0 };
    },
    prerender: (drawing, { defaultProjectionData }) => {
      const into = drawing as WebGL2RenderingContext;
      upload(into);
      if (!vertices || !origin || strength() === 0) return;

      // The matrix is taken to the origin the buildings were traced from: a
      // float has not the precision for a street measured from Greenwich.
      const world = defaultProjectionData.mainMatrix as ArrayLike<number>;
      const matrix = Float32Array.from(world);
      for (let row = 0; row < 4; row += 1) {
        matrix[12 + row] = world[row]! * origin.x + world[4 + row]! * origin.y + world[12 + row]!;
      }

      const { drawingBufferWidth: width, drawingBufferHeight: height } = into;
      into.activeTexture(into.TEXTURE0);
      into.bindTexture(into.TEXTURE_2D, texture);
      if (size.width !== width || size.height !== height) {
        into.texImage2D(
          into.TEXTURE_2D,
          0,
          into.RGBA,
          width,
          height,
          0,
          into.RGBA,
          into.UNSIGNED_BYTE,
          null,
        );
        for (const filter of [into.TEXTURE_MIN_FILTER, into.TEXTURE_MAG_FILTER]) {
          into.texParameteri(into.TEXTURE_2D, filter, into.LINEAR);
        }
        for (const wrap of [into.TEXTURE_WRAP_S, into.TEXTURE_WRAP_T]) {
          into.texParameteri(into.TEXTURE_2D, wrap, into.CLAMP_TO_EDGE);
        }
        size = { width, height };
      }

      into.bindFramebuffer(into.FRAMEBUFFER, target);
      into.framebufferTexture2D(
        into.FRAMEBUFFER,
        into.COLOR_ATTACHMENT0,
        into.TEXTURE_2D,
        texture,
        0,
      );
      into.viewport(0, 0, width, height);
      for (const test of [
        into.DEPTH_TEST,
        into.STENCIL_TEST,
        into.CULL_FACE,
        into.BLEND,
        into.SCISSOR_TEST,
      ]) {
        into.disable(test);
      }
      into.colorMask(true, true, true, true);
      into.clearColor(0, 0, 0, 0);
      into.clear(into.COLOR_BUFFER_BIT);

      const length = origin.scale * Math.min(1 / Math.tan(sun.altitude * RADIANS), LONGEST_SHADOW);
      into.useProgram(castProgram);
      into.uniformMatrix4fv(into.getUniformLocation(castProgram, "matrix"), false, matrix);
      into.uniform2f(
        into.getUniformLocation(castProgram, "reach"),
        -Math.sin(sun.azimuth * RADIANS) * length,
        Math.cos(sun.azimuth * RADIANS) * length,
      );
      into.bindVertexArray(geometry);
      into.drawArrays(into.TRIANGLES, 0, vertices);
      into.bindVertexArray(null);
      into.bindFramebuffer(into.FRAMEBUFFER, null);
    },
    render: (drawing) => {
      const into = drawing as WebGL2RenderingContext;
      const alpha = strength();
      if (!vertices || alpha === 0) return;

      const [red, green, blue] = sun.altitude < 14 ? [0.27, 0.22, 0.42] : [0.2, 0.27, 0.42];
      into.useProgram(layProgram);
      into.activeTexture(into.TEXTURE0);
      into.bindTexture(into.TEXTURE_2D, texture);
      into.uniform1i(into.getUniformLocation(layProgram, "shadows"), 0);
      into.uniform4f(
        into.getUniformLocation(layProgram, "tint"),
        red! * alpha,
        green! * alpha,
        blue! * alpha,
        alpha,
      );
      into.enable(into.BLEND);
      into.blendFunc(into.ONE, into.ONE_MINUS_SRC_ALPHA);
      into.disable(into.DEPTH_TEST);
      into.disable(into.STENCIL_TEST);
      into.bindVertexArray(nothing);
      into.drawArrays(into.TRIANGLES, 0, 3);
      into.bindVertexArray(null);
    },
  };

  return {
    layer,
    setSun: (next) => {
      sun = next;
      map.triggerRepaint();
    },
    trace: (source, sourceLayer) => {
      cancelAnimationFrame(frame);
      const centre = gl.MercatorCoordinate.fromLngLat(map.getCenter());
      const from: Origin = {
        x: centre.x,
        y: centre.y,
        scale: centre.meterInMercatorCoordinateUnits(),
      };
      const project = ([lng, lat]: number[]): [number, number] => {
        const at = gl.MercatorCoordinate.fromLngLat([lng!, lat!]);
        return [at.x - from.x, at.y - from.y];
      };
      const features = map.querySourceFeatures(source, { sourceLayer });
      const traced: number[] = [];
      let next = 0;

      const slice = () => {
        const until = performance.now() + SLICE_MS;
        while (next < features.length && performance.now() < until) {
          const { geometry: shape, properties } = features[next]!;
          next += 1;
          if (properties.hide_3d) continue;
          const height = Number(properties.render_height ?? DEFAULT_HEIGHT_METRES);
          if (shape.type === "Polygon") {
            traceBuilding(shape.coordinates, height, project, traced);
          } else if (shape.type === "MultiPolygon") {
            for (const rings of shape.coordinates) traceBuilding(rings, height, project, traced);
          }
        }
        if (next < features.length) {
          frame = requestAnimationFrame(slice);
          return;
        }
        pending = Float32Array.from(traced);
        pendingOrigin = from;
        map.triggerRepaint();
      };
      slice();
    },
    dispose: () => {
      cancelAnimationFrame(frame);
    },
  };
};
