import type { ShaderSource } from "@memoriaengine/graphics";
import { sun } from "./sun.ts";
import { windShader, windWgsl } from "./grass.ts";

const sunNumbers = sun.map((value) => value.toFixed(4)).join(", ");
const sunward = `vec3(${sunNumbers})`;

const terrainVertex = `layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUv;
layout(location=3) in vec2 aShade;
out vec3 world;
out vec3 normal;
out vec2 uv;
out vec2 shade;
void main() {
  world = aPosition; normal = aNormal; uv = aUv; shade = aShade;
  gl_Position = uCamera * vec4(aPosition, 1.0);
}`;

const terrainFragment = `in vec3 world;
in vec3 normal;
in vec2 uv;
in vec2 shade;
out vec4 fragment;
${windShader}
float chanceAt(vec2 at) { return fract(sin(dot(at, vec2(127.1, 311.7))) * 43758.5453); }
float noiseAt(vec2 at) {
  vec2 cell = floor(at), part = fract(at);
  part = part * part * (3.0 - 2.0 * part);
  return mix(mix(chanceAt(cell), chanceAt(cell + vec2(1, 0)), part.x),
    mix(chanceAt(cell + vec2(0, 1)), chanceAt(cell + vec2(1, 1)), part.x), part.y);
}
void main() {
  vec3 grass = texture(uGrass, world.xz / 520.0).rgb;
  grass *= 0.72 + 0.62 * texture(uGrass, world.zx / 2300.0 + 0.3).g;
  float noise = texture(uGrass, world.xz / 170.0).g + texture(uEarth, world.zx / 420.0).r - 0.75;
  vec3 lies = normalize(normal);
  float light = 0.62 + 0.52 * max(0.0, dot(lies, ${sunward}));
  vec3 colour;
  if (shade.y < 0.0) {
    // How much of each ground is here, run together at the edges and roughened.
    vec4 ground = texture(uGround, (world.xz - uBoard.xy) * uBoard.zw);
    vec3 track = texture(uTrack, world.xz / 420.0).rgb * 1.12;
    vec3 earth = texture(uEarth, world.xz / 380.0).rgb;
    colour = mix(grass, track, smoothstep(0.36, 0.62, ground.r + noise * 0.42));
    colour = mix(colour, earth, smoothstep(0.36, 0.62, ground.g + noise * 0.42));
    if (ground.b > 0.5) {
      // The bed shows through where it is shallow, bent a little by what runs over it.
      float bank = ground.a;
      vec2 at = world.xz / 62.0;
      vec2 bend = vec2(noiseAt(at + vec2(0.0, -uTime * 0.5)), noiseAt(at.yx + vec2(uTime * 0.4, 7.0))) - 0.5;
      vec3 bed = texture(uEarth, (world.xz + bend * 26.0) / 300.0).rgb * vec3(0.62, 0.86, 0.72);
      float deep = 1.0 - smoothstep(0.1, 0.95, bank + bend.x * 0.25);
      colour = mix(bed, vec3(0.13, 0.36, 0.37), 0.42 + 0.46 * deep);
      // Light gathers in thin moving lines on it.
      float lines = 1.0 - abs(noiseAt(at * 1.25 + bend * 1.3 - vec2(uTime * 0.22, uTime * 0.12)) * 2.0 - 1.0);
      colour += pow(lines, 7.0) * vec3(0.13, 0.17, 0.15);
      // The sky lies on it, broken by the ripples, and it wets its banks.
      colour = mix(colour, vec3(0.62, 0.78, 0.86), 0.12 + 0.22 * smoothstep(0.55, 0.85, noiseAt(at * vec2(0.7, 1.6) + bend + uTime * 0.16)));
      colour = mix(colour, vec3(0.84, 0.93, 0.92), 0.5 * smoothstep(0.8, 0.97, bank + bend.y * 0.22));
      light = 1.0;
    }
    else {
      // Where the land is steep its rock shows.
      vec3 face = texture(uEarth, vec2(world.x + world.z, world.y * 1.4) / 330.0).rgb * vec3(1.14, 1.0, 0.85);
      colour = mix(colour, face, 1.0 - smoothstep(0.66, 0.8, lies.y + noise * 0.08));
      // Low ground is a deeper green, and high ground is lit through.
      colour *= mix(vec3(0.86, 0.92, 0.9), vec3(1.12, 1.08, 0.96), smoothstep(20.0, 330.0, world.y));
    }
  } else {
    vec3 rock = texture(uEarth, uv).rgb;
    rock = mix(rock, rock * vec3(1.12, 0.92, 0.7), 0.6) * 1.08;
    // Turf hangs over the lip, and throws a little shade under it.
    float lip = 7.0 + 17.0 * clamp(noise, 0.0, 1.0);
    colour = mix(grass * 0.86, rock, smoothstep(lip - 3.0, lip + 3.0, shade.y));
    colour *= 1.0 - 0.28 * smoothstep(lip, lip + 4.0, shade.y) * (1.0 - smoothstep(lip + 4.0, lip + 18.0, shade.y));
    light = 0.66 + 0.52 * max(0.0, dot(normal, ${sunward}));
  }
  if (shade.y < 0.0 && normal.y > 0.5) colour *= 0.96 + 0.1 * gust(world.xz, uTime);
  fragment = vec4(colour * light * shade.x, 1.0);
}`;

/** Leaves the depth alone. */
const depthFragment = `void main() {}`;

const flatVertex = `layout(location=0) in vec3 aPosition;
layout(location=1) in vec2 aUv;
layout(location=2) in vec4 aColour;
layout(location=3) in float aStyle;
out vec2 uv;
out vec4 colour;
flat out float style;
void main() { uv = aUv; colour = aColour; style = aStyle; gl_Position = uCamera * vec4(aPosition, 1.0); }`;

/** How a flat piece is filled: the numbers its vertices carry. */
export const styles = { tile: 0, ring: 1, soft: 2, picture: 3, plain: 4, leaf: 5, ripple: 6 } as const;
const flatFragment = `in vec2 uv;
in vec4 colour;
flat in float style;
out vec4 fragment;
void main() {
  vec4 made = colour;
  vec2 edge = min(uv, 1.0 - uv);
  float inside = min(edge.x, edge.y);
  // A picture's alpha is how far its leaves stir, in the sheet's own texels.
  vec2 stir = vec2(sin(uTime * 2.3 + uv.y * 190.0 + uv.x * 70.0), cos(uTime * 2.9 + uv.x * 210.0)) * colour.a / 1024.0;
  vec4 texel = texture(uSheet, style > 2.5 && style < 3.5 ? uv + stir : uv);
  if (style < 0.5) {
    if (inside < 0.03) discard;
    float rim = 1.0 - smoothstep(0.03, 0.085, inside);
    float sweep = 0.5 + 0.5 * sin(uTime * 2.6 - (uv.x + uv.y) * 2.4);
    made.a *= 0.8 + 0.2 * sweep + rim * 0.75;
    made.rgb += rim * 0.2 + sweep * 0.05;
  } else if (style < 1.5) {
    float ring = smoothstep(0.015, 0.03, inside) * (1.0 - smoothstep(0.07, 0.09, inside));
    vec2 corner = abs(uv - 0.5);
    made.a *= ring * (0.45 + 0.55 * step(0.24, min(corner.x, corner.y)));
  } else if (style < 2.5) {
    made.a *= pow(max(0.0, 1.0 - length(uv - 0.5) * 2.0), 0.8);
  } else if (style < 3.5) {
    if (texel.a < 0.4) discard;
    made = vec4(texel.rgb * colour.rgb, smoothstep(0.4, 0.75, texel.a));
  } else if (style > 5.5) {
    float ring = length(uv - 0.5) * 2.0;
    made.a *= smoothstep(0.62, 0.84, ring) * (1.0 - smoothstep(0.86, 1.0, ring));
  } else if (style > 4.5) {
    vec2 at = (uv - 0.5) * 2.0;
    if (abs(at.y) > 0.5 * (1.0 - at.x * at.x)) discard;
    made.rgb *= 0.75 + 0.5 * uv.y;
  }
  if (made.a < 0.004) discard;
  fragment = made;
}`;

const terrainCorner = `struct Corner {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) shade: vec2f,
}
@vertex fn vertex(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) shade: vec2f,
) -> Corner {
  return Corner(clipPosition(uniforms.uCamera * vec4f(position, 1.0)), position, normal, uv, shade);
}`;

/** The ground. `uBoard` is the board's corner in the world, and one over its size. */
export const terrainShader: ShaderSource = {
  label: "the ground of a field",
  uniforms: { uCamera: "mat4", uBoard: "vec4", uTime: "float" },
  textures: { uGrass: "sampled", uTrack: "sampled", uEarth: "sampled", uGround: "sampled" },
  glsl: { vertex: terrainVertex, fragment: terrainFragment },
  // Every picture is read before the first branch: WGSL reads none where points beside each other part ways.
  wgsl: `${terrainCorner}
${windWgsl}
fn chanceAt(at: vec2f) -> f32 { return fract(sin(dot(at, vec2f(127.1, 311.7))) * 43758.5453); }
fn noiseAt(at: vec2f) -> f32 {
  let cell = floor(at);
  var part = fract(at);
  part = part * part * (3.0 - 2.0 * part);
  return mix(mix(chanceAt(cell), chanceAt(cell + vec2f(1.0, 0.0)), part.x),
    mix(chanceAt(cell + vec2f(0.0, 1.0)), chanceAt(cell + vec2f(1.0, 1.0)), part.x), part.y);
}
@fragment fn fragment(corner: Corner) -> @location(0) vec4f {
  let world = corner.world;
  let shade = corner.shade;
  let time = uniforms.uTime;
  let sunward = vec3f(${sunNumbers});
  var grass = textureSample(uGrass, uGrassSampler, world.xz / 520.0).rgb;
  grass *= 0.72 + 0.62 * textureSample(uGrass, uGrassSampler, world.zx / 2300.0 + 0.3).g;
  let rough = textureSample(uGrass, uGrassSampler, world.xz / 170.0).g
    + textureSample(uEarth, uEarthSampler, world.zx / 420.0).r - 0.75;
  let ground = textureSample(uGround, uGroundSampler, (world.xz - uniforms.uBoard.xy) * uniforms.uBoard.zw);
  let track = textureSample(uTrack, uTrackSampler, world.xz / 420.0).rgb * 1.12;
  let earth = textureSample(uEarth, uEarthSampler, world.xz / 380.0).rgb;
  let at = world.xz / 62.0;
  let bend = vec2f(
    noiseAt(at + vec2f(0.0, -time * 0.5)),
    noiseAt(at.yx + vec2f(time * 0.4, 7.0)),
  ) - 0.5;
  let bed = textureSample(uEarth, uEarthSampler, (world.xz + bend * 26.0) / 300.0).rgb * vec3f(0.62, 0.86, 0.72);
  let face = textureSample(uEarth, uEarthSampler, vec2f(world.x + world.z, world.y * 1.4) / 330.0).rgb
    * vec3f(1.14, 1.0, 0.85);
  let stone = textureSample(uEarth, uEarthSampler, corner.uv).rgb;
  let lies = normalize(corner.normal);
  var light = 0.62 + 0.52 * max(0.0, dot(lies, sunward));
  var colour: vec3f;
  if (shade.y < 0.0) {
    colour = mix(grass, track, smoothstep(0.36, 0.62, ground.r + rough * 0.42));
    colour = mix(colour, earth, smoothstep(0.36, 0.62, ground.g + rough * 0.42));
    if (ground.b > 0.5) {
      let bank = ground.a;
      let deep = 1.0 - smoothstep(0.1, 0.95, bank + bend.x * 0.25);
      colour = mix(bed, vec3f(0.13, 0.36, 0.37), 0.42 + 0.46 * deep);
      let lines = 1.0 - abs(noiseAt(at * 1.25 + bend * 1.3 - vec2f(time * 0.22, time * 0.12)) * 2.0 - 1.0);
      colour += pow(max(lines, 0.0), 7.0) * vec3f(0.13, 0.17, 0.15);
      let sky = noiseAt(at * vec2f(0.7, 1.6) + bend + time * 0.16);
      colour = mix(colour, vec3f(0.62, 0.78, 0.86), 0.12 + 0.22 * smoothstep(0.55, 0.85, sky));
      colour = mix(colour, vec3f(0.84, 0.93, 0.92), 0.5 * smoothstep(0.8, 0.97, bank + bend.y * 0.22));
      light = 1.0;
    } else {
      colour = mix(colour, face, 1.0 - smoothstep(0.66, 0.8, lies.y + rough * 0.08));
      colour *= mix(vec3f(0.86, 0.92, 0.9), vec3f(1.12, 1.08, 0.96), smoothstep(20.0, 330.0, world.y));
    }
  } else {
    let rock = mix(stone, stone * vec3f(1.12, 0.92, 0.7), 0.6) * 1.08;
    let lip = 7.0 + 17.0 * clamp(rough, 0.0, 1.0);
    colour = mix(grass * 0.86, rock, smoothstep(lip - 3.0, lip + 3.0, shade.y));
    colour *= 1.0 - 0.28 * smoothstep(lip, lip + 4.0, shade.y) * (1.0 - smoothstep(lip + 4.0, lip + 18.0, shade.y));
    light = 0.66 + 0.52 * max(0.0, dot(corner.normal, sunward));
  }
  if (shade.y < 0.0 && corner.normal.y > 0.5) { colour *= 0.96 + 0.1 * gust(world.xz, time); }
  return vec4f(colour * light * shade.x, 1.0);
}`,
};

/** The ground as the sun sees it: its depth alone. */
export const depthShader: ShaderSource = {
  label: "the shade of a field",
  uniforms: { uCamera: "mat4" },
  glsl: { vertex: terrainVertex, fragment: depthFragment },
  wgsl: `${terrainCorner}
@fragment fn fragment(corner: Corner) -> @location(0) vec4f { return vec4f(1.0); }`,
};

/** A flat piece, filled as its style says. */
export const flatShader: ShaderSource = {
  label: "a flat piece of a field",
  uniforms: { uCamera: "mat4", uTime: "float" },
  textures: { uSheet: "sampled" },
  glsl: { vertex: flatVertex, fragment: flatFragment },
  wgsl: `struct Corner {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) colour: vec4f,
  @location(2) @interpolate(flat, either) style: f32,
}
@vertex fn vertex(
  @location(0) position: vec3f,
  @location(1) uv: vec2f,
  @location(2) colour: vec4f,
  @location(3) style: f32,
) -> Corner {
  return Corner(clipPosition(uniforms.uCamera * vec4f(position, 1.0)), uv, colour, style);
}
@fragment fn fragment(corner: Corner) -> @location(0) vec4f {
  let uv = corner.uv;
  let colour = corner.colour;
  let style = corner.style;
  let time = uniforms.uTime;
  var made = colour;
  let edge = min(uv, 1.0 - uv);
  let inside = min(edge.x, edge.y);
  let stir = vec2f(sin(time * 2.3 + uv.y * 190.0 + uv.x * 70.0), cos(time * 2.9 + uv.x * 210.0)) * colour.a / 1024.0;
  let texel = textureSample(uSheet, uSheetSampler, select(uv, uv + stir, style > 2.5 && style < 3.5));
  if (style < 0.5) {
    if (inside < 0.03) { discard; }
    let rim = 1.0 - smoothstep(0.03, 0.085, inside);
    let sweep = 0.5 + 0.5 * sin(time * 2.6 - (uv.x + uv.y) * 2.4);
    made.a *= 0.8 + 0.2 * sweep + rim * 0.75;
    made = vec4f(made.rgb + rim * 0.2 + sweep * 0.05, made.a);
  } else if (style < 1.5) {
    let ring = smoothstep(0.015, 0.03, inside) * (1.0 - smoothstep(0.07, 0.09, inside));
    let corners = abs(uv - 0.5);
    made.a *= ring * (0.45 + 0.55 * step(0.24, min(corners.x, corners.y)));
  } else if (style < 2.5) {
    made.a *= pow(max(0.0, 1.0 - length(uv - 0.5) * 2.0), 0.8);
  } else if (style < 3.5) {
    if (texel.a < 0.4) { discard; }
    made = vec4f(texel.rgb * colour.rgb, smoothstep(0.4, 0.75, texel.a));
  } else if (style > 5.5) {
    let ring = length(uv - 0.5) * 2.0;
    made.a *= smoothstep(0.62, 0.84, ring) * (1.0 - smoothstep(0.86, 1.0, ring));
  } else if (style > 4.5) {
    let at = (uv - 0.5) * 2.0;
    if (abs(at.y) > 0.5 * (1.0 - at.x * at.x)) { discard; }
    made = vec4f(made.rgb * (0.75 + 0.5 * uv.y), made.a);
  }
  if (made.a < 0.004) { discard; }
  return made;
}`,
};
