/** One triangle over the whole view. */
export const wholeVertex = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

/** Blurs along one way. What is no brighter than the floor is left out. */
export const blurFragment = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec2 uTexel; // one over the size of what is drawn to
uniform vec2 uStep;
uniform float uFloor;
out vec4 fragment;
void main() {
  vec2 at = gl_FragCoord.xy * uTexel;
  vec3 sum = vec3(0.0);
  float whole = 0.0;
  for (int i = -5; i <= 5; i++) {
    float share = exp(-float(i * i) / 11.0);
    vec3 colour = texture(uImage, at + uStep * float(i)).rgb;
    float bright = max(colour.r, max(colour.g, colour.b));
    sum += colour * share * (uFloor > 0.0 ? smoothstep(uFloor, 1.0, bright) : 1.0);
    whole += share;
  }
  fragment = vec4(sum / whole, 1.0);
}`;

/**
 * Lights the finished picture. Each point's place in the world is read back from its depth, so the sun, the shade
 * of the clouds and the haze fall alike on the engine's prairie, on the board and on the characters.
 */
export const lightFragment = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
uniform sampler2D uColour, uDepth, uGlow;
uniform sampler2DShadow uShade;
uniform mat4 uWorld, uSunCamera;
uniform vec4 uView; // the part of the display drawn to
uniform vec2 uSize;
uniform vec3 uSun;
uniform vec3 uMood; // what the light of this field is multiplied by
uniform float uTime, uShadeTexel, uHalf, uGlowing;
uniform float uNear; // the pixels one unit takes up at a distance of one
out vec4 fragment;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(cell), hash(cell + vec2(1, 0)), f.x), mix(hash(cell + vec2(0, 1)), hash(cell + 1.0), f.x), f.y);
}
/** How much sun comes between the clouds. */
float clearSky(vec3 world) {
  vec2 at = (world.xz - uSun.xz * world.y / uSun.y) / 1500.0 + vec2(uTime * 0.021, uTime * -0.008);
  float cloud = noise(at) * 0.6 + noise(at * 2.3 + 7.0) * 0.28 + noise(at * 5.1 + 3.0) * 0.12;
  return 1.0 - smoothstep(0.5, 0.68, cloud);
}
float unshaded(vec3 world) {
  vec4 seen = uSunCamera * vec4(world + uSun * 5.0, 1.0);
  vec3 at = seen.xyz * 0.5 + 0.5;
  vec2 out2 = abs(seen.xy);
  if (max(out2.x, out2.y) > 0.995 || at.z >= 1.0) return 1.0;
  float turn = hash(gl_FragCoord.xy) * 6.2832;
  float lit = 0.0;
  for (int i = 0; i < 12; i++) {
    float angle = turn + float(i) * 2.39996;
    vec2 off = vec2(cos(angle), sin(angle)) * sqrt((float(i) + 0.5) / 12.0) * uShadeTexel * 4.5;
    lit += texture(uShade, vec3(at.xy + off, at.z));
  }
  return mix(lit / 12.0, 1.0, smoothstep(0.9, 0.995, max(out2.x, out2.y)));
}
vec3 placeAt(ivec2 texel) {
  vec2 view = (vec2(texel) + 0.5 - uView.xy) / uView.zw;
  vec4 placed = uWorld * vec4(vec3(view, texelFetch(uDepth, texel, 0).r) * 2.0 - 1.0, 1.0);
  return placed.xyz / placed.w;
}
/** The shorter of two steps to the points beside this one, so that an edge of something nearer is not leant on. */
vec3 along(ivec2 texel, ivec2 way, vec3 here) {
  vec3 on = placeAt(texel + way) - here, back = here - placeAt(texel - way);
  return dot(on, on) < dot(back, back) ? on : back;
}
/** How open to the sky a point is: less in corners, at the foot of a cliff and between things that stand close. */
float openness(ivec2 texel, vec3 world, float far) {
  vec3 lies = normalize(cross(along(texel, ivec2(1, 0), world), along(texel, ivec2(0, 1), world)));
  const float reach = 95.0;
  float wide = clamp(reach * uNear / far, 3.0, 120.0);
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
  float shut = 0.0;
  ivec2 last = ivec2(uSize) - 1;
  for (int i = 0; i < 14; i++) {
    float angle = turn + float(i) * 2.39996;
    vec2 off = vec2(cos(angle), sin(angle)) * wide * sqrt((float(i) + 0.5) / 14.0);
    vec3 to = placeAt(clamp(texel + ivec2(off), ivec2(0), last)) - world;
    float gone = length(to) + 0.01;
    shut += max(0.0, dot(lies, to) / gone - 0.12) * (1.0 - smoothstep(reach * 0.5, reach * 1.6, gone));
  }
  return 1.0 - min(1.0, shut / 14.0 * 1.9);
}
void main() {
  ivec2 texel = ivec2(gl_FragCoord.xy);
  float depth = texelFetch(uDepth, texel, 0).r;
  if (depth >= 1.0) discard;
  gl_FragDepth = depth;
  vec2 view = (gl_FragCoord.xy - uView.xy) / uView.zw;
  vec4 placed = uWorld * vec4(vec3(view, depth) * 2.0 - 1.0, 1.0);
  vec3 world = placed.xyz / placed.w;
  vec2 at = gl_FragCoord.xy / uSize;

  // The art is shown as it was painted: the light only leans on it.
  vec3 colour = texelFetch(uColour, texel, 0).rgb;

  float sunlight = unshaded(world) * mix(0.66, 1.0, clearSky(world));
  colour *= mix(vec3(0.66, 0.72, 0.84), vec3(1.16, 1.12, 1.03), sunlight);
  colour *= mix(vec3(0.5, 0.54, 0.62), vec3(1.0), openness(texel, world, 1.0 / placed.w));
  // The prairie pales a little with distance.
  float away = length(max(abs(world.xz) - uHalf, 0.0));
  colour = mix(colour, vec3(0.72, 0.82, 0.86), 0.55 * uGlowing * (1.0 - exp(-away / 2400.0)));
  colour += uGlowing * texture(uGlow, at).rgb * vec3(0.4, 0.37, 0.3);

  colour *= uMood;

  vec2 corner = view - 0.5;
  colour *= 1.0 - 0.18 * pow(dot(corner, corner) * 1.5, 1.6);
  fragment = vec4(colour + (hash(gl_FragCoord.xy + 0.5) - 0.5) / 255.0, 1.0);
}`;

/** One colour over the whole picture. */
export const plainFragment = `#version 300 es
precision mediump float;
uniform vec3 uColour;
out vec4 colour;
void main() {
  colour = vec4(uColour, 1.0);
}`;
