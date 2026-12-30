import { sun } from "./sun.ts";
import { windShader } from "./grass.ts";

const sunward = `vec3(${sun.map((value) => value.toFixed(4)).join(", ")})`;

export const terrainVertex = `#version 300 es
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUv;
layout(location=3) in vec2 aShade;
uniform mat4 uCamera;
out vec3 world;
out vec3 normal;
out vec2 uv;
out vec2 shade;
void main() {
  world = aPosition; normal = aNormal; uv = aUv; shade = aShade;
  gl_Position = uCamera * vec4(aPosition, 1.0);
}`;

export const terrainFragment = `#version 300 es
precision highp float;
in vec3 world;
in vec3 normal;
in vec2 uv;
in vec2 shade;
uniform sampler2D uGrass, uTrack, uEarth, uGround;
uniform vec4 uBoard; // the board's corner in the world, and one over its size
uniform float uTime;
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
export const depthFragment = `#version 300 es
void main() {}`;

export const flatVertex = `#version 300 es
layout(location=0) in vec3 aPosition;
layout(location=1) in vec2 aUv;
layout(location=2) in vec4 aColour;
layout(location=3) in float aStyle;
uniform mat4 uCamera;
out vec2 uv;
out vec4 colour;
flat out float style;
void main() { uv = aUv; colour = aColour; style = aStyle; gl_Position = uCamera * vec4(aPosition, 1.0); }`;

/** How a flat piece is filled: the numbers its vertices carry. */
export const styles = { tile: 0, ring: 1, soft: 2, picture: 3, plain: 4, leaf: 5, ripple: 6 } as const;
export const flatFragment = `#version 300 es
precision highp float;
in vec2 uv;
in vec4 colour;
flat in float style;
uniform sampler2D uSheet;
uniform float uTime;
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
