import type { ShaderSource } from "@memoriaengine/graphics";

/** One triangle over the whole view. */
const wholeVertex = `void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

/** Blurs along one way. What is no brighter than the floor is left out. */
const blurFragment = `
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
const lightFragment = `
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
  vec4 seen = uSunCamera * vec4(world + uSun * 6.5, 1.0);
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
const plainFragment = `
out vec4 colour;
void main() {
  colour = vec4(uColour, 1.0);
}`;

const wholeWgsl = `@vertex fn vertex(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  return clipPosition(vec4f(vec2f(f32(index & 1u), f32(index >> 1u)) * 4.0 - 1.0, 0.0, 1.0));
}`;

/** `uTexel` is one over the size of what is drawn to. */
export const blurShader: ShaderSource = {
  label: "the blur of a field's picture",
  uniforms: { uTexel: "vec2", uStep: "vec2", uFloor: "float" },
  textures: { uImage: "sampled" },
  glsl: { vertex: wholeVertex, fragment: blurFragment },
  wgsl: `${wholeWgsl}
@fragment fn fragment(@builtin(position) place: vec4f) -> @location(0) vec4f {
  let at = place.xy * uniforms.uTexel;
  var sum = vec3f(0.0);
  var whole = 0.0;
  for (var i = -5; i <= 5; i++) {
    let share = exp(-f32(i * i) / 11.0);
    let colour = textureSampleLevel(uImage, uImageSampler, at + uniforms.uStep * f32(i), 0.0).rgb;
    let bright = max(colour.r, max(colour.g, colour.b));
    var kept = 1.0;
    if (uniforms.uFloor > 0.0) { kept = smoothstep(uniforms.uFloor, 1.0, bright); }
    sum += colour * share * kept;
    whole += share;
  }
  return vec4f(sum / whole, 1.0);
}`,
};

/**
 * `uView` is the part of the display drawn to, `uMood` what the light of this field is multiplied by, and `uNear` the
 * pixels one unit takes up at a distance of one.
 */
export const lightShader: ShaderSource = {
  label: "the light of a field",
  uniforms: {
    uWorld: "mat4",
    uSunCamera: "mat4",
    uView: "vec4",
    uSize: "vec2",
    uSun: "vec3",
    uMood: "vec3",
    uTime: "float",
    uShadeTexel: "float",
    uHalf: "float",
    uGlowing: "float",
    uNear: "float",
  },
  textures: { uColour: "fetched", uDepth: "fetched", uGlow: "sampled", uShade: "compared" },
  glsl: { vertex: wholeVertex, fragment: lightFragment },
  wgsl: `${wholeWgsl}
fn hash(p: vec2f) -> f32 {
  var q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
fn noise(p: vec2f) -> f32 {
  let cell = floor(p);
  var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(cell), hash(cell + vec2f(1.0, 0.0)), f.x),
    mix(hash(cell + vec2f(0.0, 1.0)), hash(cell + 1.0), f.x), f.y);
}
fn clearSky(world: vec3f) -> f32 {
  let sun = uniforms.uSun;
  let time = uniforms.uTime;
  let at = (world.xz - sun.xz * world.y / sun.y) / 1500.0 + vec2f(time * 0.021, time * -0.008);
  let cloud = noise(at) * 0.6 + noise(at * 2.3 + 7.0) * 0.28 + noise(at * 5.1 + 3.0) * 0.12;
  return 1.0 - smoothstep(0.5, 0.68, cloud);
}
fn unshaded(world: vec3f, place: vec2f) -> f32 {
  let seen = uniforms.uSunCamera * vec4f(world + uniforms.uSun * 6.5, 1.0);
  let at = seen.xyz * 0.5 + 0.5;
  let beyond = abs(seen.xy);
  if (max(beyond.x, beyond.y) > 0.995 || at.z >= 1.0) { return 1.0; }
  let turn = hash(place) * 6.2832;
  var lit = 0.0;
  for (var i = 0; i < 12; i++) {
    let angle = turn + f32(i) * 2.39996;
    let off = vec2f(cos(angle), sin(angle)) * sqrt((f32(i) + 0.5) / 12.0) * uniforms.uShadeTexel * 4.5;
    lit += textureSampleCompareLevel(uShade, uShadeSampler, at.xy + off, at.z);
  }
  return mix(lit / 12.0, 1.0, smoothstep(0.9, 0.995, max(beyond.x, beyond.y)));
}
fn placeAt(texel: vec2i) -> vec3f {
  let view = (vec2f(texel) + 0.5 - uniforms.uView.xy) / uniforms.uView.zw;
  let placed = uniforms.uWorld * vec4f(vec3f(view, textureLoad(uDepth, texel, 0).r) * 2.0 - 1.0, 1.0);
  return placed.xyz / placed.w;
}
fn along(texel: vec2i, way: vec2i, here: vec3f) -> vec3f {
  let on = placeAt(texel + way) - here;
  let back = here - placeAt(texel - way);
  return select(back, on, dot(on, on) < dot(back, back));
}
fn openness(texel: vec2i, world: vec3f, far: f32, place: vec2f) -> f32 {
  let lies = normalize(cross(along(texel, vec2i(1, 0), world), along(texel, vec2i(0, 1), world)));
  let reach = 95.0;
  let wide = clamp(reach * uniforms.uNear / far, 3.0, 120.0);
  let turn = fract(52.9829189 * fract(dot(place, vec2f(0.06711056, 0.00583715)))) * 6.2832;
  var shut = 0.0;
  let last = vec2i(uniforms.uSize) - 1;
  for (var i = 0; i < 14; i++) {
    let angle = turn + f32(i) * 2.39996;
    let off = vec2f(cos(angle), sin(angle)) * wide * sqrt((f32(i) + 0.5) / 14.0);
    let to = placeAt(clamp(texel + vec2i(off), vec2i(0), last)) - world;
    let gone = length(to) + 0.01;
    shut += max(0.0, dot(lies, to) / gone - 0.12) * (1.0 - smoothstep(reach * 0.5, reach * 1.6, gone));
  }
  return 1.0 - min(1.0, shut / 14.0 * 1.9);
}
struct Lit { @location(0) colour: vec4f, @builtin(frag_depth) depth: f32 }
@fragment fn fragment(@builtin(position) position: vec4f) -> Lit {
  let place = position.xy;
  let texel = vec2i(place);
  let depth = textureLoad(uDepth, texel, 0).r;
  if (depth >= 1.0) { discard; }
  let view = (place - uniforms.uView.xy) / uniforms.uView.zw;
  let placed = uniforms.uWorld * vec4f(vec3f(view, depth) * 2.0 - 1.0, 1.0);
  let world = placed.xyz / placed.w;
  var colour = textureLoad(uColour, texel, 0).rgb;
  let sunlight = unshaded(world, place) * mix(0.66, 1.0, clearSky(world));
  colour *= mix(vec3f(0.66, 0.72, 0.84), vec3f(1.16, 1.12, 1.03), sunlight);
  colour *= mix(vec3f(0.5, 0.54, 0.62), vec3f(1.0), openness(texel, world, 1.0 / placed.w, place));
  let away = length(max(abs(world.xz) - uniforms.uHalf, vec2f(0.0)));
  colour = mix(colour, vec3f(0.72, 0.82, 0.86), 0.55 * uniforms.uGlowing * (1.0 - exp(-away / 2400.0)));
  let glow = textureSampleLevel(uGlow, uGlowSampler, place / uniforms.uSize, 0.0).rgb;
  colour += uniforms.uGlowing * glow * vec3f(0.4, 0.37, 0.3);
  colour *= uniforms.uMood;
  let corner = view - 0.5;
  colour *= 1.0 - 0.18 * pow(dot(corner, corner) * 1.5, 1.6);
  return Lit(vec4f(colour + (hash(place + 0.5) - 0.5) / 255.0, 1.0), depth);
}`,
};

export const plainShader: ShaderSource = {
  label: "one colour over a field's picture",
  uniforms: { uColour: "vec3" },
  glsl: { vertex: wholeVertex, fragment: plainFragment },
  wgsl: `${wholeWgsl}
@fragment fn fragment() -> @location(0) vec4f { return vec4f(uniforms.uColour, 1.0); }`,
};
