import { compileProgram } from "./shaderProgram";
import type { CustomLayerInterface, GlMap } from "./engine";
import { FINISH_LIBRARY, FINISHES, type FinishName } from "./finishes";

export const FINISH_LAYER_ID = "style-finish";

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

const NOISE_SIZE = 512;
/** Texels to the coarsest cell, so the noise repeats every 64 cells. */
const NOISE_CELL = 8;
const OCTAVES = 4;

/** Clouds in red and green and plain specks in blue, all of which tile. */
export const drawNoise = (size = NOISE_SIZE): Uint8Array => {
  let seed = 20261224;
  const random = () => {
    // A small generator of its own, so that every visit gets the same paper.
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const cloud = () => {
    const sum = new Float32Array(size * size);
    for (let octave = 0; octave < OCTAVES; octave += 1) {
      const cell = NOISE_CELL >> octave;
      const count = size / cell;
      const lattice = Float32Array.from({ length: count * count }, random);
      const weight = 0.5 ** (octave + 1);
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const [cx, cy] = [Math.floor(x / cell), Math.floor(y / cell)];
          const ease = (t: number) => t * t * (3 - 2 * t);
          const [fx, fy] = [ease((x % cell) / cell), ease((y % cell) / cell)];
          const value = (dx: number, dy: number) =>
            lattice[((cy + dy) % count) * count + ((cx + dx) % count)]!;
          const top = value(0, 0) + (value(1, 0) - value(0, 0)) * fx;
          const bottom = value(0, 1) + (value(1, 1) - value(0, 1)) * fx;
          sum[y * size + x]! += weight * (top + (bottom - top) * fy);
        }
      }
    }
    return sum;
  };
  const [red, green] = [cloud(), cloud()];
  const full = 1 - 0.5 ** OCTAVES;
  const pixels = new Uint8Array(size * size * 4);
  for (let at = 0; at < size * size; at += 1) {
    pixels[at * 4] = (red[at]! / full) * 255;
    pixels[at * 4 + 1] = (green[at]! / full) * 255;
    pixels[at * 4 + 2] = random() * 255;
    pixels[at * 4 + 3] = 255;
  }
  return pixels;
};

/** Works the picture over once the map has drawn it, and before the names go on. */
export const createFinishLayer = (
  map: GlMap,
  name: FinishName,
  onProjected: (matrix: ArrayLike<number>) => void = () => {},
): CustomLayerInterface => {
  let program: WebGLProgram;
  let picture: WebGLTexture;
  let noise: WebGLTexture;
  let nothing: WebGLVertexArrayObject;
  let uniforms: Record<string, WebGLUniformLocation | null> = {};
  let centre = map.getCenter();
  const origin = { x: 0, y: 0 };

  /**
   * The paper goes with the ground when the map is dragged. It is followed step
   * by step, not worked out from the zoom, which would send it streaming past at
   * every pinch.
   */
  const follow = () => {
    const was = map.project(centre);
    const { clientWidth, clientHeight } = map.getCanvas();
    origin.x -= was.x - clientWidth / 2;
    origin.y += was.y - clientHeight / 2;
    centre = map.getCenter();
  };

  return {
    id: FINISH_LAYER_ID,
    type: "custom",
    renderingMode: "2d",
    onAdd: (_, added) => {
      const context = added as WebGL2RenderingContext;
      program = compileProgram(context, VERTEX, FINISH_LIBRARY + FINISHES[name].body);
      uniforms = Object.fromEntries(
        ["picture", "noise", "size", "origin", "ratio", "zoom"].map((key) => [
          key,
          context.getUniformLocation(program, key),
        ]),
      );
      nothing = context.createVertexArray();
      picture = context.createTexture();
      noise = context.createTexture();
      context.activeTexture(context.TEXTURE0);
      context.bindTexture(context.TEXTURE_2D, noise);
      context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false);
      context.texImage2D(
        context.TEXTURE_2D,
        0,
        context.RGBA,
        NOISE_SIZE,
        NOISE_SIZE,
        0,
        context.RGBA,
        context.UNSIGNED_BYTE,
        drawNoise(),
      );
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
    },
    onRemove: (_, removed) => {
      const context = removed as WebGL2RenderingContext;
      context.deleteProgram(program);
      context.deleteTexture(picture);
      context.deleteTexture(noise);
      context.deleteVertexArray(nothing);
    },
    render: (drawing, { defaultProjectionData }) => {
      onProjected(defaultProjectionData.mainMatrix as ArrayLike<number>);
      const context = drawing as WebGL2RenderingContext;
      const { drawingBufferWidth: width, drawingBufferHeight: height } = context;
      follow();

      context.activeTexture(context.TEXTURE1);
      context.bindTexture(context.TEXTURE_2D, noise);
      context.activeTexture(context.TEXTURE0);
      context.bindTexture(context.TEXTURE_2D, picture);
      context.copyTexImage2D(context.TEXTURE_2D, 0, context.RGBA8, 0, 0, width, height, 0);
      context.generateMipmap(context.TEXTURE_2D);
      for (const wrap of [context.TEXTURE_WRAP_S, context.TEXTURE_WRAP_T]) {
        context.texParameteri(context.TEXTURE_2D, wrap, context.CLAMP_TO_EDGE);
      }
      context.texParameteri(
        context.TEXTURE_2D,
        context.TEXTURE_MIN_FILTER,
        context.LINEAR_MIPMAP_LINEAR,
      );

      context.useProgram(program);
      context.uniform1i(uniforms.picture!, 0);
      context.uniform1i(uniforms.noise!, 1);
      context.uniform2f(uniforms.size!, width, height);
      context.uniform2f(uniforms.origin!, origin.x, origin.y);
      context.uniform1f(uniforms.ratio!, width / map.getCanvas().clientWidth);
      context.uniform1f(uniforms.zoom!, map.getZoom());
      context.disable(context.BLEND);
      context.disable(context.DEPTH_TEST);
      context.disable(context.STENCIL_TEST);
      context.disable(context.CULL_FACE);
      context.bindVertexArray(nothing);
      context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
      context.bindVertexArray(null);
    },
  };
};
