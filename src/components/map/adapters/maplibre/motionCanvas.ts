import { compileProgram } from "./shaderProgram";
import type { GlMap } from "./engine";

/**
 * What moves on a map is drawn on a canvas of its own.
 *
 * MapLibre has no way to redraw one layer, so moving anything inside the map
 * means drawing every road again for each frame. Here the map is drawn once and
 * then left alone, and only the light passing over it is drawn again.
 */
export type MotionScene = {
  /** Whether it can be drawn while the map is moving, or has to wait for it. */
  followsMap: boolean;
  start: (context: WebGL2RenderingContext) => void;
  /** The map has come to rest, and its canvas can be read. */
  settle: (context: WebGL2RenderingContext) => void;
  draw: (
    context: WebGL2RenderingContext,
    frame: { matrix: ArrayLike<number> | null; time: number },
  ) => void;
};

/** Everything drawn here is soft, and a third of the pixels do for it. */
const MAX_RATIO = 1.25;

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Light laid over a copy of the map, which it can brighten where the map is bright. */
export const createLightOver = (map: GlMap, body: string): MotionScene => {
  let program: WebGLProgram;
  let picture: WebGLTexture;
  let nothing: WebGLVertexArrayObject;
  let settled = false;

  return {
    followsMap: false,
    start: (context) => {
      program = compileProgram(context, VERTEX, body);
      picture = context.createTexture();
      nothing = context.createVertexArray();
      context.bindTexture(context.TEXTURE_2D, picture);
      for (const [name, value] of [
        [context.TEXTURE_MIN_FILTER, context.LINEAR],
        [context.TEXTURE_MAG_FILTER, context.LINEAR],
        [context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE],
        [context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE],
      ] as const) {
        context.texParameteri(context.TEXTURE_2D, name, value);
      }
      context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, true);
    },
    settle: (context) => {
      context.bindTexture(context.TEXTURE_2D, picture);
      context.texImage2D(
        context.TEXTURE_2D,
        0,
        context.RGBA,
        context.RGBA,
        context.UNSIGNED_BYTE,
        map.getCanvas(),
      );
      settled = true;
    },
    draw: (context, { time }) => {
      if (!settled) return;
      context.useProgram(program);
      context.bindTexture(context.TEXTURE_2D, picture);
      context.uniform2f(
        context.getUniformLocation(program, "size"),
        map.getCanvas().clientWidth,
        map.getCanvas().clientHeight,
      );
      context.uniform1f(context.getUniformLocation(program, "time"), time);
      context.disable(context.BLEND);
      context.bindVertexArray(nothing);
      context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
    },
  };
};

export type MotionCanvas = {
  settle: () => void;
  draw: (frame: { matrix: ArrayLike<number> | null; time: number }) => void;
  setShown: (shown: boolean) => void;
  remove: () => void;
};

/** Lies between the map and the photographs standing on it. */
export const createMotionCanvas = (map: GlMap, scene: MotionScene): MotionCanvas | null => {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!context) return null;

  canvas.setAttribute("aria-hidden", "true");
  canvas.dataset.mapMotion = "";
  Object.assign(canvas.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    opacity: "0",
    transition: "opacity 300ms",
  });
  map.getCanvas().after(canvas);
  scene.start(context);

  return {
    settle: () => {
      if (!context.isContextLost()) scene.settle(context);
    },
    draw: (frame) => {
      if (context.isContextLost()) return;
      const { clientWidth, clientHeight } = map.getCanvas();
      const ratio = Math.min(devicePixelRatio, MAX_RATIO);
      const [width, height] = [Math.round(clientWidth * ratio), Math.round(clientHeight * ratio)];
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      context.viewport(0, 0, width, height);
      context.clearColor(0, 0, 0, 0);
      context.clear(context.COLOR_BUFFER_BIT);
      scene.draw(context, frame);
    },
    setShown: (shown) => {
      canvas.style.opacity = shown ? "1" : "0";
    },
    remove: () => {
      canvas.remove();
      // Browsers keep only so many of these, and give up the oldest without asking.
      context.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
};
