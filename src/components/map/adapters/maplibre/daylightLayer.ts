import { LIGHTS } from "../../../../util/daylight";
import { compileProgram } from "./shaderProgram";
import type { CustomLayerInterface, GlMap } from "./engine";

export const DAYLIGHT_LAYER_ID = "daylight-bands";

/** Whole at the first zoom and gone by the second, where a place has one light. */
const FADE_FROM_ZOOM = 3;
const FADE_TO_ZOOM = 5;

const RADIANS = Math.PI / 180;
/** Worlds either side of the first, for a map wide enough to repeat itself. */
const COPIES = 5;

const VERTEX = `#version 300 es
uniform mat4 matrix;
out vec2 mercator;
void main() {
  mercator = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float world = float(gl_InstanceID - ${(COPIES - 1) / 2});
  gl_Position = matrix * vec4(mercator.x + world, mercator.y, 0.0, 1.0);
}`;
// The sun's altitude at each pixel. Mercator's own formula gives the sine of the
// latitude without an arctangent, and comparing sines saves an arcsine too.
const FRAGMENT = `#version 300 es
precision highp float;
const int LIGHTS = ${LIGHTS.length};
in vec2 mercator;
uniform vec3 sun; // sine and cosine of the declination, and the longitude it stands over
uniform float opacity;
uniform float lowest[LIGHTS];
uniform vec4 tints[LIGHTS];
out vec4 colour;
void main() {
  float sine = tanh(${Math.PI} * (1.0 - 2.0 * mercator.y));
  float cosine = sqrt(1.0 - sine * sine);
  float altitude = sine * sun.x + cosine * sun.y * cos(${2 * Math.PI} * mercator.x - ${Math.PI} - sun.z);
  float edge = fwidth(altitude);
  vec4 tint = tints[LIGHTS - 1];
  for (int i = LIGHTS - 2; i >= 0; i--) {
    tint = mix(tint, tints[i], smoothstep(-edge, edge, altitude - lowest[i]));
  }
  colour = tint * opacity;
}`;

const TINTS = Float32Array.from(
  LIGHTS.flatMap(({ colour, weight }) => [
    ...[1, 3, 5].map((at) => (Number.parseInt(colour.slice(at, at + 2), 16) / 255) * weight),
    weight,
  ]),
);
const LOWEST = Float32Array.from(LIGHTS.map(({ downTo }) => Math.sin(downTo * RADIANS)));

export type DaylightBands = {
  layer: CustomLayerInterface;
  setSun: (overhead: { lng: number; lat: number }) => void;
};

/** The light everywhere at once: day, golden hour, blue hour, twilight and night. */
export const createDaylightBands = (map: GlMap): DaylightBands => {
  let overhead = { lng: 0, lat: 0 };
  let program: WebGLProgram;
  let nothing: WebGLVertexArrayObject;

  return {
    layer: {
      id: DAYLIGHT_LAYER_ID,
      type: "custom",
      renderingMode: "2d",
      onAdd: (_, added) => {
        const context = added as WebGL2RenderingContext;
        program = compileProgram(context, VERTEX, FRAGMENT);
        nothing = context.createVertexArray();
      },
      onRemove: (_, removed) => {
        const context = removed as WebGL2RenderingContext;
        context.deleteProgram(program);
        context.deleteVertexArray(nothing);
      },
      render: (drawing, { defaultProjectionData }) => {
        const opacity = Math.min(
          1,
          (FADE_TO_ZOOM - map.getZoom()) / (FADE_TO_ZOOM - FADE_FROM_ZOOM),
        );
        if (opacity <= 0) return;

        const context = drawing as WebGL2RenderingContext;
        const uniform = (name: string) => context.getUniformLocation(program, name);
        context.useProgram(program);
        context.uniformMatrix4fv(
          uniform("matrix"),
          false,
          Float32Array.from(defaultProjectionData.mainMatrix as ArrayLike<number>),
        );
        context.uniform3f(
          uniform("sun"),
          Math.sin(overhead.lat * RADIANS),
          Math.cos(overhead.lat * RADIANS),
          overhead.lng * RADIANS,
        );
        context.uniform1f(uniform("opacity"), opacity);
        context.uniform1fv(uniform("lowest"), LOWEST);
        context.uniform4fv(uniform("tints"), TINTS);
        context.enable(context.BLEND);
        context.blendFunc(context.ONE, context.ONE_MINUS_SRC_ALPHA);
        context.disable(context.DEPTH_TEST);
        context.disable(context.STENCIL_TEST);
        context.disable(context.CULL_FACE);
        context.bindVertexArray(nothing);
        context.drawArraysInstanced(context.TRIANGLE_STRIP, 0, 4, COPIES);
        context.bindVertexArray(null);
      },
    },
    setSun: (next) => {
      overhead = next;
      map.triggerRepaint();
    },
  };
};
