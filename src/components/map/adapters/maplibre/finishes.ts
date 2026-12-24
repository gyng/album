/**
 * What a style does to its picture once the map has been drawn.
 *
 * Each is the body of a fragment shader over the whole canvas, beneath the names
 * and the photographs. `at` reads the picture, `glow` a blurred copy of it, and
 * `fbm` a cloud of noise that stays with the ground as the map is moved.
 *
 * None may move a road by more than a pixel or two: the pins are drawn
 * afterwards, where the road really is.
 */
export type FinishName = "neon" | "crt" | "halftone" | "watercolour" | "woodblock" | "sketch";

export const FINISH_LIBRARY = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform sampler2D noise;
uniform vec2 size;    // of the canvas, in device pixels
uniform vec2 origin;  // how far the ground has moved under the canvas
uniform float ratio;  // device pixels to a CSS pixel
uniform float zoom;
in vec2 uv;
out vec4 colour;

vec3 at(vec2 place) { return textureLod(picture, clamp(place, 0.0, 1.0), 0.0).rgb; }
float light(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
/** Two independent clouds, each around a half. */
vec2 fbm(vec2 p) { return texture(noise, p / 64.0).rg; }
float speck(vec2 p) { return texture(noise, p / 64.0).b; }

/** The picture's own mipmaps, read a little off the grid so that no block shows. */
vec3 glow(vec2 place, float level, float above) {
  vec2 off = exp2(level) * 0.75 / size;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 corner = vec2(i & 1, i >> 1) * 2.0 - 1.0;
    sum += textureLod(picture, place + corner * off, level).rgb;
  }
  return max(sum * 0.25 - above, 0.0);
}
/** From far off the lines are hairs, too thin to glow, and are lit up instead. */
float lit(float near) { return mix(1.7, near, smoothstep(5.0, 11.0, zoom)); }
/** The level whose texels are this many CSS pixels across. */
float reach(float pixels) { return log2(max(1.0, pixels * ratio)); }
`;

export const FINISHES: Record<FinishName, { body: string }> = {
  // The tubes sit back, so that what runs along them is the bright thing.
  neon: {
    body: `
void main() {
  vec3 c = at(uv) * lit(0.6);
  c += glow(uv, reach(5.0), mix(0.02, 0.12, smoothstep(5.0, 11.0, zoom))) * lit(0.45) + glow(uv, reach(24.0), 0.08) * 0.75;
  float r = length(uv - 0.5);
  colour = vec4((1.0 - exp(-c * 1.3)) * (1.0 - r * r * 0.4), 1.0);
}`,
  },
  // Phosphor that spills a little, under range rings and the lines it is drawn in.
  crt: {
    body: `
void main() {
  vec3 c = at(uv) * lit(0.7);
  c += glow(uv, reach(3.0), 0.12) * 0.28 + glow(uv, reach(22.0), 0.06) * 0.5;
  vec2 from = (uv - 0.5) * size / size.y;
  float away = length(from);
  float ring = abs(fract(away * 5.0) - 0.5);
  c += vec3(0.0, 0.10, 0.05) * smoothstep(0.494, 0.5, ring);
  c *= 0.9 + 0.1 * sin(gl_FragCoord.y / ratio * 2.0944);
  colour = vec4(c * (1.0 - away * away * 0.45), 1.0);
}`,
  },
  // Four plates, each screened at its own angle and laid down a little out of true.
  halftone: {
    body: `
float plate(vec2 p, float angle, float ink, float pitch) {
  float c = cos(angle), s = sin(angle);
  vec2 cell = fract(mat2(c, -s, s, c) * p / pitch) - 0.5;
  float edge = 0.7 / (pitch * ratio);
  return smoothstep(edge, -edge, length(cell) - sqrt(clamp(ink, 0.0, 1.0)) * 0.66);
}
void main() {
  vec2 p = gl_FragCoord.xy / ratio + origin;
  vec2 slip = vec2(0.8, -0.5) * ratio / size;
  vec3 clean = at(uv);
  vec3 sheet = vec3(0.965, 0.925, 0.83);
  vec3 ink = 1.0 - min(vec3(1.0), vec3(at(uv + slip).r, clean.g, at(uv - slip).b) / vec3(0.95, 0.895, 0.77));
  float key = min(ink.r, min(ink.g, ink.b));
  ink -= key * 0.75;
  vec3 c = sheet;
  c *= mix(vec3(1.0), vec3(0.13, 0.56, 0.66), plate(p, 0.262, ink.r * 1.2, 3.6));
  c *= mix(vec3(1.0), vec3(0.90, 0.32, 0.30), plate(p, 1.309, ink.g, 3.6));
  c *= mix(vec3(1.0), vec3(0.98, 0.80, 0.24), plate(p, 0.0, ink.b * 0.9, 3.6));
  c *= mix(vec3(1.0), vec3(0.17, 0.13, 0.12), plate(p, 0.785, smoothstep(0.3, 0.95, key) * 1.1, 3.2));
  c += (speck(p * 0.9) - 0.5) * 0.04;
  colour = vec4(mix(c, clean, 0.35), 1.0);
}`,
  },
  // Edges that wander, and pigment that pools and dries.
  watercolour: {
    body: `
void main() {
  vec2 p = gl_FragCoord.xy / ratio + origin;
  vec2 wander = (fbm(p / 26.0) - 0.5) + (fbm(p / 7.0) - 0.5) * 0.3;
  vec2 place = uv + wander * 5.5 * ratio / size;
  vec3 c = at(place);
  float edge = clamp((light(textureLod(picture, place, reach(4.0)).rgb) - light(c)) * 2.6, 0.0, 0.3);
  vec3 sheet = vec3(0.992, 0.975, 0.935);
  float pool = fbm(p / 90.0).r;
  vec3 pigment = (sheet - c) * (0.62 + 0.85 * pool + edge * 2.0) * (0.84 + 0.32 * fbm(p / 2.6).g);
  colour = vec4(sheet - pigment + (fbm(p * 0.55).r - 0.5) * 0.05, 1.0);
}`,
  },
  // Colour blocks a hair off the key block, the grain of the plank in both, and
  // waves cut into the sea.
  woodblock: {
    body: `
void main() {
  vec2 p = gl_FragCoord.xy / ratio + origin;
  vec3 clean = at(uv);
  float key = smoothstep(0.42, 0.24, light(clean));
  vec3 c = mix(at(uv + vec2(1.1, 0.7) * ratio / size), clean, key);
  float sea = smoothstep(0.08, 0.16, c.b - c.r) * smoothstep(0.32, 0.5, light(c));
  c *= 0.93 + 0.14 * fbm(vec2(p.x / 3.2 + (fbm(p / 60.0).r - 0.5) * 9.0, p.y / 150.0)).r;
  vec2 scale = p / vec2(34.0, 15.0);
  scale.x += 0.5 * mod(floor(scale.y), 2.0);
  vec2 from = fract(scale) - vec2(0.5, 0.0);
  float away = length(from * vec2(1.0, 0.62));
  float wave = smoothstep(0.055, 0.0, abs(away - 0.44)) + smoothstep(0.05, 0.0, abs(away - 0.29)) * 0.8;
  c = mix(c, vec3(0.93, 0.93, 0.86), sea * wave * 0.32);
  float rubbed = smoothstep(0.52, 0.75, fbm(p / 38.0).g);
  colour = vec4(mix(c, vec3(0.95, 0.90, 0.79), rubbed * 0.13 * (1.0 - key)), 1.0);
}`,
  },
  // A hand that is not quite steady, and a pencil that catches the tooth of the paper.
  sketch: {
    body: `
void main() {
  vec2 p = gl_FragCoord.xy / ratio + origin;
  vec2 shake = fbm(p / 13.0) - 0.5;
  vec3 c = at(uv + shake * 3.6 * ratio / size);
  // A second, fainter pass beside the first, as a line is gone over.
  vec3 again = at(uv + (fbm(p / 17.0 + 23.0) - 0.5) * 6.0 * ratio / size);
  vec3 sheet = vec3(0.957, 0.937, 0.886);
  float tooth = fbm(vec2(p.x + p.y * 0.6, p.y - p.x * 0.6) * vec2(1.5, 0.5)).r;
  float pencil = 0.66 + 0.5 * smoothstep(0.3, 0.68, tooth);
  vec3 mark = max((sheet - c) * pencil, (sheet - again) * pencil * 0.42);
  colour = vec4(sheet - mark * 0.94, 1.0);
}`,
  },
};
