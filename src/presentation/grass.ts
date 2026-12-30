import type { Mat4, Vec3 } from "@memoriaengine/runtime";
import { createProgram, releaseProgram } from "@memoriaengine/runtime/rendering";
import { directions, opposite, side, steps, type FieldMap, type Tile } from "../tactics/map.ts";
import { chances } from "./chance.ts";
import { landOf } from "./land.ts";
import { cornerX, cornerZ, groundAt, tileSize, worldHeight } from "./space.ts";

/** The wind over the field, from 0 to 1. Grass and trees bend to the same gusts. */
export const windShader = `
float gust(vec2 at, float time) {
  float wave = sin(dot(at, vec2(0.0052, 0.0021)) - time * 1.7 + sin(at.y * 0.0043 + time * 0.31) * 1.7);
  return 0.5 + 0.5 * wave * (0.65 + 0.35 * sin(at.x * 0.0017 - time * 0.45));
}`;

const treaders = 8;
const vertex = `#version 300 es
layout(location=0) in vec4 aRoot;  // where it grows, and how tall
layout(location=1) in vec4 aBlade; // the way it leans, its own tone and the moment it sways by
uniform mat4 uCamera;
uniform vec3 uRight;
uniform float uTime;
uniform sampler2D uGrass, uMarks;
uniform vec4 uBoard;
uniform vec3 uFeet[${treaders}];
out vec3 colour;
${windShader}
void main() {
  float up = float(gl_VertexID / 2) / 2.0;
  float across = gl_VertexID == 4 ? 0.0 : float(gl_VertexID % 2) * 2.0 - 1.0;
  float wind = gust(aRoot.xz, uTime);
  vec2 lean = aBlade.xy + vec2(0.6, 0.24) * wind + vec2(0.13, 0.08) * sin(uTime * 5.0 + aBlade.w);
  float tall = aRoot.w;
  for (int i = 0; i < ${treaders}; i++) {
    vec3 off = aRoot.xyz - uFeet[i];
    float near = (1.0 - smoothstep(12.0, 34.0, length(off.xz))) * step(abs(off.y), 25.0);
    lean += normalize(off.xz + 0.001) * near * 1.5;
    tall *= 1.0 - 0.5 * near;
  }
  float bend = up * up * tall;
  vec3 at = aRoot.xyz + uRight * across * (1.0 - up * 0.55) * (0.9 + tall * 0.035);
  at.xz += lean * bend;
  at.y += up * tall * (1.0 - 0.25 * min(1.0, dot(lean, lean)));
  // The colour of the ground it grows from, lighter toward the tip and where the wind lays it over.
  vec3 ground = textureLod(uGrass, aRoot.xz / 520.0, 3.0).rgb;
  ground *= 0.72 + 0.62 * textureLod(uGrass, aRoot.zx / 2300.0 + 0.3, 2.0).g;
  colour = ground * mix(vec3(0.95), vec3(1.16, 1.18, 1.0) * aBlade.z, up) * (1.0 + 0.16 * wind * up);
  vec2 on = (aRoot.xz - uBoard.xy) * uBoard.zw;
  if (min(on.x, on.y) > 0.0 && max(on.x, on.y) < 1.0) {
    vec4 mark = textureLod(uMarks, on, 0.0);
    colour = mix(colour, mark.rgb * (0.8 + 0.7 * up), mark.a * 0.75 * step(aRoot.w, 24.0));
  }
  gl_Position = uCamera * vec4(at, 1.0);
}`;
const fragment = `#version 300 es
precision highp float;
in vec3 colour;
out vec4 fragment;
void main() { fragment = vec4(colour, 1.0); }`;

const stride = 8;

/** Every blade: where it grows and how tall, the way it leans, its tone and its own moment. */
export function growGrass(map: FieldMap): Float32Array<ArrayBuffer> {
  const chance = chances(7);
  const out: number[] = [];
  const blade = (x: number, y: number, z: number, tall: number, leanX = 0, leanZ = 0) => {
    const loose = 0.75;
    const lean = [leanX + (chance() - 0.5) * loose, leanZ + (chance() - 0.5) * loose];
    out.push(x, y, z, tall, ...lean, 0.8 + chance() * 0.45, chance() * 6.3);
  };
  // It grows in drifts: thick in some places and thin in others.
  const drift = (x: number, z: number) =>
    0.5 + 0.28 * Math.sin(x * 0.013 + Math.sin(z * 0.009) * 2) + 0.28 * Math.sin(z * 0.017 + Math.sin(x * 0.011) * 2);
  const groundOf = (tile: Tile | undefined) => tile?.ground;
  for (const tile of map.tiles) {
    const [left, top] = [cornerX(map, tile.x), cornerZ(map, tile.z)];
    if (tile.ground === "grass")
      for (let i = 0; i < 120; i++) {
        const [u, v] = [chance(), chance()];
        const [x, z] = [left + u * tileSize, top + v * tileSize];
        // It gives way to a track, some way into the tile beside it.
        const edges = directions.some((direction) => {
          const ground = groundOf(map.at(tile.x + steps[direction][0], tile.z + steps[direction][1]));
          if (ground !== "track" && ground !== "earth") return false;
          const away = direction === "n" ? v : direction === "s" ? 1 - v : direction === "w" ? u : 1 - u;
          return away < 0.12 + chance() * 0.16;
        });
        const thick = drift(x, z);
        if (edges || chance() > 0.25 + thick) continue;
        blade(x, groundAt(map, x, z), z, 5 + chance() * 6 + thick * 4);
      }
    for (const direction of directions) {
      const [sx, sz] = steps[direction];
      const beside = map.at(tile.x + sx, tile.z + sz);
      const place = (along: number, out: number) => [
        left + (sx ? (sx > 0 ? 1 : 0) + sx * out : along) * tileSize,
        top + (sz ? (sz > 0 ? 1 : 0) + sz * out : along) * tileSize,
      ];
      // A fringe hangs over every edge the ground falls away from.
      const falls = !beside || Math.max(...side(tile, direction)) > Math.max(...side(beside, opposite(direction)));
      if (tile.ground === "grass" && falls)
        for (let i = 0; i < 22; i++) {
          const [x, z] = place(chance(), -0.008);
          blade(x, groundAt(map, x, z), z, 7 + chance() * 10, sx * 0.7, sz * 0.7);
        }
      // Reeds stand in the shallows, in clumps.
      if (tile.ground === "water" && beside && beside.ground !== "water" && beside.ground !== "track")
        for (let clump = 0; clump < 2; clump++) {
          const along = chance();
          if (chance() < 0.35) continue;
          for (let i = 0; i < 13; i++) {
            const [x, z] = place(Math.max(0, Math.min(1, along + (chance() - 0.5) * 0.2)), -0.04 - chance() * 0.07);
            blade(x, worldHeight(tile.height), z, 26 + chance() * 30);
          }
        }
    }
  }
  // The land around the field, where no one treads: high at its edge, and thinner the farther off.
  const land = landOf(map);
  const edges = map.tiles.filter((tile) => directions.some((d) => !map.at(tile.x + steps[d][0], tile.z + steps[d][1])));
  for (let i = 0; i < 30000; i++) {
    const { x: column, z: row } = edges[Math.floor(chance() * edges.length)];
    const [angle, far] = [chance() * Math.PI * 2, 60 + chance() ** 1.8 * 1000];
    const x = cornerX(map, column + 0.5) + Math.cos(angle) * far;
    const z = cornerZ(map, row + 0.5) + Math.sin(angle) * far;
    const at = map.at(Math.floor(x / tileSize + map.width / 2), Math.floor(z / tileSize + map.depth / 2));
    if (at || land.groundAt(x, z) !== "grass" || chance() > 0.35 + drift(x, z)) continue;
    const y = land.at(x, z);
    // None grows where the land is too steep.
    if (Math.hypot(land.at(x + 20, z) - y, land.at(x, z + 20) - y) > 17) continue;
    blade(x, y, z, 9 + chance() * 11 + drift(x, z) * 7);
  }
  return Float32Array.from(out);
}

/** The grass of a field, drawn blade by blade. It lies down in the wind and under feet. */
export class Grass {
  readonly #program;
  readonly #vao;
  readonly #buffer;
  readonly #marks;
  readonly #count;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly map: FieldMap,
  ) {
    const blades = growGrass(map);
    this.#count = blades.length / stride;
    this.#program = createProgram(gl, vertex, fragment);
    this.#vao = gl.createVertexArray();
    this.#buffer = gl.createBuffer();
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    gl.bufferData(gl.ARRAY_BUFFER, blades, gl.STATIC_DRAW);
    for (const location of [0, 1]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 4, gl.FLOAT, false, stride * 4, location * 16);
      gl.vertexAttribDivisor(location, 1);
    }
    gl.bindVertexArray(null);
    this.#marks = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.#marks);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, map.width, map.depth);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  /** Draws every blade. `ground` is what it grows from, `marks` the tiles lit up and `feet` what treads it down. */
  draw(
    camera: Mat4,
    right: Vec3,
    time: number,
    ground: WebGLTexture,
    marks: readonly { tile: Tile; colour: readonly number[] }[],
    feet: readonly Vec3[],
  ): number {
    const { gl, map } = this;
    const lit = new Uint8Array(map.width * map.depth * 4);
    for (const { tile, colour } of marks)
      lit.set(
        colour.map((value) => Math.round(value * 255)),
        (tile.z * map.width + tile.x) * 4,
      );
    const at = (name: string) => gl.getUniformLocation(this.#program, name);
    gl.useProgram(this.#program);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.#marks);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, map.width, map.depth, gl.RGBA, gl.UNSIGNED_BYTE, lit);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, ground);
    gl.uniform1i(at("uGrass"), 0);
    gl.uniform1i(at("uMarks"), 1);
    gl.uniformMatrix4fv(at("uCamera"), false, camera);
    gl.uniform3f(at("uRight"), ...right);
    gl.uniform1f(at("uTime"), time);
    gl.uniform4f(
      at("uBoard"),
      cornerX(map, 0),
      cornerZ(map, 0),
      1 / (map.width * tileSize),
      1 / (map.depth * tileSize),
    );
    const trodden = Array.from({ length: treaders }, (_, index) => feet[index] ?? [0, -9999, 0]);
    gl.uniform3fv(at("uFeet"), trodden.flat());
    gl.bindVertexArray(this.#vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 5, this.#count);
    gl.bindVertexArray(null);
    return 1;
  }

  dispose() {
    const { gl } = this;
    releaseProgram(gl, this.#program);
    gl.deleteVertexArray(this.#vao);
    gl.deleteBuffer(this.#buffer);
    gl.deleteTexture(this.#marks);
  }
}
