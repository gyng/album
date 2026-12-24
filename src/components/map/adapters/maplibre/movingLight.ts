import type { FinishName } from "./finishes";

const HEAD = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform vec2 size; // in CSS pixels
uniform float time;
in vec2 uv;
out vec4 colour;
float light(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
/** Written as light over what is there, which every browser composites alike. */
void lay(vec3 c) { colour = vec4(c, clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0)); }
`;

const CLOUD = `float cell(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cell(i), cell(i + vec2(1, 0)), f.x), mix(cell(i + vec2(0, 1)), cell(i + 1.0), f.x), f.y);
}
`;

/** The light that passes over a finished map, for the finishes that have some. */
export const MOVING_LIGHT: Partial<Record<FinishName, string>> = {
  // A beam goes round and leaves the streets glowing; a band rolls up the tube.
  crt: `${HEAD}
void main() {
  float bright = light(texture(picture, uv).rgb);
  vec2 from = (uv - 0.5) * size / size.y;
  float turn = fract((atan(from.y, from.x) + time * 0.8) / 6.28318);
  float beam = pow(1.0 - turn, 7.0) * smoothstep(0.0, 0.006, turn);
  beam *= smoothstep(1.2, 0.05, length(from));
  float roll = exp(-pow((uv.y - fract(time * 0.07) * 1.3 + 0.15) * 14.0, 2.0));
  lay(vec3(0.35, 1.0, 0.6) * (beam * (0.07 + bright * 1.3) + roll * (0.015 + bright * 0.25)));
}`,
  // Glints that lengthen and close on open water.
  watercolour: `${HEAD}
${CLOUD}void main() {
  vec3 c = texture(picture, uv).rgb;
  float sea = smoothstep(0.14, 0.26, c.b - c.r) * smoothstep(0.3, 0.45, light(c));
  vec2 p = uv * size;
  float drift = cloud(p / 60.0 + time * 0.08);
  float glint = cloud(vec2(p.x / 38.0 + time * 0.22, p.y / 7.0) + drift * 2.0)
    * cloud(vec2(p.x / 21.0 - time * 0.16, p.y / 4.5) + 9.0);
  lay(vec3(1.0, 0.99, 0.95) * sea * smoothstep(0.42, 0.62, glint) * 0.5);
}`,
  // A swell that passes under the waves the finish has cut, and catches their crests.
  woodblock: `${HEAD}
${CLOUD}
void main() {
  vec3 c = texture(picture, uv).rgb;
  float sea = smoothstep(0.08, 0.16, c.b - c.r) * smoothstep(0.32, 0.5, light(c));
  vec2 p = uv * size;
  float crest = smoothstep(0.62, 0.76, light(c));
  float swell = sin((p.x * 0.4 + p.y) / 26.0 + cloud(p / 110.0) * 6.0 - time * 1.1);
  lay(vec3(1.0, 0.98, 0.9) * sea * crest * smoothstep(0.1, 1.0, swell) * 0.5);
}`,
};
