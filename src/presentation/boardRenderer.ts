import { loadStage } from "@memoriaengine/formats/g1m";
import type { Mat4, Vec3 } from "@memoriaengine/runtime";
import { createProgram, releaseProgram } from "@memoriaengine/runtime/rendering";
import { directions, opposite, side, steps, type FieldMap, type PropPlacement, type Tile } from "../tactics/map.ts";
import { depthFragment, flatFragment, flatVertex, styles, terrainFragment, terrainVertex } from "./boardShaders.ts";
import { Grass } from "./grass.ts";
import { boardHalf, Life } from "./life.ts";
import { landOf, margin } from "./land.ts";
import { cornerX, cornerZ, groundAt, tileSize, worldHeight } from "./space.ts";
import { acrossSun, sun, sunCamera } from "./sun.ts";
import { buildTerrain, terrainStride } from "./terrainMesh.ts";

type Read = (name: string) => Promise<{ bytes: Uint8Array }>;
type Colour = readonly [r: number, g: number, b: number, a: number];
type Rect = readonly [left: number, top: number, right: number, bottom: number];
/** A tile lit up, or ringed as the one under the pointer. */
export type Mark = { tile: Tile; colour: Colour; style?: "tile" | "ring" };
/** An arrow over the ground that points a way. The one that is chosen is larger, and gold. */
export type Arrow = { at: Vec3; yaw: number; chosen: boolean };

const sheets = ["prairie", "ruins"] as const;
type Sheet = (typeof sheets)[number];
const grounds = ["grass", "track", "earth", "ground"] as const;

/** The pictures scenery is cut from: the rectangle in texels, how wide it stands and the shade gathered under it. */
const cutouts: Record<string, { sheet: Sheet; rect: Rect; width: number; shadow: number; sway?: number }> = {
  tree: { sheet: "prairie", rect: [270, 709, 502, 1016], width: 250, shadow: 90, sway: 4 },
  oak: { sheet: "ruins", rect: [668, 500, 1012, 862], width: 270, shadow: 95, sway: 4 },
  boulder: { sheet: "prairie", rect: [12, 835, 250, 1014], width: 128, shadow: 78 },
  ruin: { sheet: "ruins", rect: [24, 691, 402, 879], width: 160, shadow: 88 },
  rubble: { sheet: "ruins", rect: [10, 439, 528, 671], width: 170, shadow: 88 },
  flowers: { sheet: "prairie", rect: [868, 578, 996, 656], width: 52, shadow: 0, sway: 3 },
  tuft: { sheet: "prairie", rect: [774, 640, 892, 757], width: 50, shadow: 0, sway: 3 },
  pebble: { sheet: "prairie", rect: [59, 764, 123, 826], width: 26, shadow: 15 },
};

/** How wide and high a piece of scenery stands. */
export function sizeOf({ kind, scale = 1 }: PropPlacement) {
  const { width, rect } = cutouts[kind];
  return { width: width * scale, height: ((width * (rect[3] - rect[1])) / (rect[2] - rect[0])) * scale };
}

type Placed = { prop: PropPlacement; at: Vec3 };
type Picture = { width: number; height: number; rgba: Uint8Array };
type Page = Awaited<ReturnType<typeof loadStage>>["pages"][number];

/** One part of a stage's page as a picture of its own. With `cover` its coverage becomes its alpha. */
function cut({ colour, coverage }: Page, rect?: Rect, cover = false): Picture {
  const { width: pageWidth, height: pageHeight } = colour.descriptor;
  const [left, top, right, bottom] = rect ?? [0, 0, pageWidth, pageHeight];
  const [width, height] = [right - left, bottom - top];
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = ((y + top) * pageWidth + x + left) * 4;
      const to = (y * width + x) * 4;
      rgba.set(colour.rgba.subarray(from, from + 3), to);
      rgba[to + 3] = cover && coverage ? coverage.rgba[from] : 255;
    }
  return { width, height, rgba };
}

const flatStride = 10;
const unitSquare = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;
/** A flat piece of four corners as the vertices of its two triangles. */
const quad = (corners: number[][], uvs: readonly (readonly number[])[], colour: Colour, style: number) =>
  [0, 1, 2, 0, 2, 3].flatMap((index) => [...corners[index], ...uvs[index], ...colour, style]);

/** Draws the board, what is lit on it and what grows on it, on the runtime's own WebGL context. */
export class BoardRenderer {
  marks: Mark[] = [];
  arrows: Arrow[] = [];
  /** Whether the edge of the field is shown, where the land goes on and units do not. */
  edged = false;
  #edge = 0;
  /** The seconds of play: water, leaves and marks move by it. */
  time = 0;

  readonly #terrain;
  readonly #flat;
  readonly #depth;
  readonly #grass;
  readonly #scene: Placed[];
  /** What flies and falls over the field, and what feet stir up. */
  readonly life: Life;
  /** Where the grass is trodden down. */
  feet: Vec3[] = [];
  readonly #textures: Partial<Record<Sheet | (typeof grounds)[number], WebGLTexture>> = {};
  #disposed = false;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly map: FieldMap,
  ) {
    const mesh = buildTerrain(map);
    this.#terrain = {
      program: createProgram(gl, terrainVertex, terrainFragment),
      ...this.#buffer([3, 3, 2, 2], terrainStride, mesh),
      count: mesh.length / terrainStride,
    };
    this.#flat = {
      program: createProgram(gl, flatVertex, flatFragment),
      ...this.#buffer([3, 2, 4, 1], flatStride),
    };
    this.#depth = createProgram(gl, terrainVertex, depthFragment);
    this.#grass = new Grass(gl, map);
    this.life = new Life(map);
    this.#scene = map.props.map((prop) => ({ prop, at: this.#propPlace(prop) }));
    this.#textures.ground = this.#groundTexture();
  }

  /** Reads the grounds and the scenery from the stages they are part of. */
  async load(read: Read): Promise<void> {
    const [prairie, ruins, hills] = await Promise.all(
      ["S000", "S005", "S007"].map((id) =>
        loadStage({ model: `${id}Model.bin.dz`, textures: `${id}Model.g1t.dz` }, read),
      ),
    );
    if (this.#disposed) return;
    const { MIRRORED_REPEAT, CLAMP_TO_EDGE } = this.gl;
    this.#textures.grass = this.#texture(cut(prairie.pages[1]), MIRRORED_REPEAT);
    this.#textures.track = this.#texture(cut(ruins.pages[2], [66, 0, 194, 256]), MIRRORED_REPEAT);
    this.#textures.earth = this.#texture(cut(hills.pages[2], [0, 262, 512, 512]), MIRRORED_REPEAT);
    this.#textures.prairie = this.#texture(cut(prairie.pages[2], undefined, true), CLAMP_TO_EDGE);
    this.#textures.ruins = this.#texture(cut(ruins.pages[4], undefined, true), CLAMP_TO_EDGE);
  }

  /** How far the board reaches from its middle. */
  get half() {
    return boardHalf(this.map);
  }

  /** Draws what of the board throws a shadow, as the sun sees it. Answers the draws made. */
  drawShade(): number {
    if (!this.#textures.ruins) return 0;
    const { gl } = this;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.#depth);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.#depth, "uCamera"), false, sunCamera);
    gl.bindVertexArray(this.#terrain.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.#terrain.count);
    let draws = 1;
    for (const sheet of sheets) draws += this.#drawFlat(sunCamera, this.#scenery(sheet, acrossSun, true), sheet);
    draws += this.#drawFlat(sunCamera, this.life.birds(this.time));
    this.#rest();
    return draws;
  }

  /** Draws the ground and what stands on it, before the characters. Answers the draws made. */
  draw(camera: Mat4, eye: Vec3, right: Vec3): number {
    if (!this.#textures.ruins) return 0;
    const { gl, map } = this;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    const { program, vao, count } = this.#terrain;
    const at = (name: string) => gl.getUniformLocation(program, name);
    gl.useProgram(program);
    gl.uniformMatrix4fv(at("uCamera"), false, camera);
    gl.uniform1f(at("uTime"), this.time);
    const [across, along] = [map.width, map.depth].map((tiles) => 1 / ((tiles + margin * 2) * tileSize));
    gl.uniform4f(at("uBoard"), cornerX(map, -margin), cornerZ(map, -margin), across, along);
    grounds.forEach((name, slot) => {
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.bindTexture(gl.TEXTURE_2D, this.#textures[name]!);
      gl.uniform1i(at(`u${name[0].toUpperCase()}${name.slice(1)}`), slot);
    });
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, count);
    const lit = this.marks.filter(({ style }) => style !== "ring");
    this.#grass.draw(camera, right, this.time, this.#textures.grass!, lit, this.feet);

    this.#blend();
    gl.depthMask(false);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1, -2);
    let draws = 2 + this.#drawFlat(camera, this.#onGround());
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true);
    for (const sheet of sheets) draws += this.#drawFlat(camera, this.#scenery(sheet, right, false, eye), sheet);
    this.#rest();
    return draws;
  }

  /** Draws what stands over the characters: the arrows and all that is in the air. Answers the draws made. */
  drawOver(camera: Mat4, right: Vec3, up: Vec3): number {
    if (!this.#textures.ruins) return 0;
    this.gl.enable(this.gl.DEPTH_TEST);
    this.#blend();
    let draws = this.#drawFlat(camera, [...this.#arrowFaces(), ...this.life.birds(this.time)]);
    this.gl.depthMask(false);
    draws += this.#drawFlat(camera, this.life.small(this.time, { right, up }));
    this.#rest();
    return draws;
  }

  dispose() {
    this.#disposed = true;
    const { gl } = this;
    for (const { program, vao, buffer } of [this.#terrain, this.#flat]) {
      releaseProgram(gl, program);
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buffer);
    }
    releaseProgram(gl, this.#depth);
    this.#grass.dispose();
    for (const texture of Object.values(this.#textures)) gl.deleteTexture(texture);
  }

  #blend() {
    const { gl } = this;
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Leaves the context as the runtime's other systems expect to find it. */
  #rest() {
    const { gl } = this;
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  #buffer(sizes: number[], stride: number, data?: Float32Array<ArrayBuffer>) {
    const { gl } = this;
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    let offset = 0;
    sizes.forEach((size, location) => {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride * 4, offset * 4);
      offset += size;
    });
    gl.bindVertexArray(null);
    return { vao, buffer };
  }

  #texture({ width, height, rgba }: Picture, wrap: number, mips = true): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    return texture;
  }

  /** How much of each ground is where, eight texels a tile: red the track, green bare earth, blue water, alpha its banks. */
  #groundTexture() {
    const detail = 8;
    const [width, depth] = [this.map.width, this.map.depth].map((tiles) => (tiles + margin * 2) * detail);
    const { groundAt } = landOf(this.map);
    const laid = Array.from({ length: width * depth }, (_, index) => {
      const [x, z] = [(index % width) + 0.5, Math.floor(index / width) + 0.5];
      return groundAt(cornerX(this.map, x / detail - margin), cornerZ(this.map, z / detail - margin));
    });
    const under = (x: number, z: number) => (x < 0 || x >= width ? undefined : laid[z * width + x]);
    const rgba = new Uint8Array(width * depth * 4);
    for (let z = 0; z < depth; z++)
      for (let x = 0; x < width; x++) {
        let [track, earth, count] = [0, 0, 0];
        for (let dz = -3; dz <= 3; dz++)
          for (let dx = -3; dx <= 3; dx++) {
            const ground = under(x + dx, z + dz);
            if (!ground) continue;
            count++;
            if (ground === "track") track++;
            if (ground === "earth") earth++;
          }
        const water = under(x, z) === "water";
        // How near the bank is, across the last four texels.
        let bank = 0;
        for (let dz = -4; dz <= 4 && water; dz++)
          for (let dx = -4; dx <= 4; dx++) {
            const ground = under(x + dx, z + dz);
            if (ground && ground !== "water") bank = Math.max(bank, 1 - (Math.hypot(dx, dz) - 1) / 4);
          }
        const share = [(track / count) * 255, (earth / count) * 255, water ? 255 : 0, bank * 255];
        rgba.set(share, (z * width + x) * 4);
      }
    return this.#texture({ width, height: depth, rgba }, this.gl.CLAMP_TO_EDGE, false);
  }

  #drawFlat(camera: Mat4, vertices: number[], sheet: Sheet = "prairie"): number {
    if (!vertices.length) return 0;
    const { gl } = this;
    const { program, vao, buffer } = this.#flat;
    gl.useProgram(program);
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "uCamera"), false, camera);
    gl.uniform1f(gl.getUniformLocation(program, "uTime"), this.time);
    gl.uniform1i(gl.getUniformLocation(program, "uSheet"), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#textures[sheet]!);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(vertices), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / flatStride);
    return 1;
  }

  #onGround(): number[] {
    const shadows = this.#scene.flatMap(({ prop, at: [x, y, z] }) => {
      const radius = cutouts[prop.kind].shadow * (prop.scale ?? 1);
      if (!radius) return [];
      const corners = unitSquare.map(([u, v]) => [x + (u * 2 - 1) * radius, y + 0.6, z + (v * 2 - 1) * radius]);
      return quad(corners, unitSquare, [0.03, 0.07, 0.02, 0.3], styles.soft);
    });
    const marks = this.marks.flatMap(({ tile, colour, style = "tile" }) => {
      const corners = unitSquare.map(([u, v], corner) => [
        cornerX(this.map, tile.x + u),
        worldHeight(tile.corners[corner]) + 0.8,
        cornerZ(this.map, tile.z + v),
      ]);
      return quad(corners, unitSquare, colour, styles[style]);
    });
    return [...shadows, ...marks, ...this.#outline()];
  }

  /** A fine line along the edge of the field, in the colour of the ring under whose turn it is. It comes and goes softly. */
  #outline(): number[] {
    this.#edge += ((this.edged ? 1 : 0) - this.#edge) * 0.14;
    const strong = this.#edge;
    if (strong < 0.02) return [];
    const { map } = this;
    const ends = { n: [0, 0, 1, 0], e: [1, 0, 1, 1], s: [1, 1, 0, 1], w: [0, 1, 0, 0] } as const;
    const [wide, tall] = [3.5, 12];
    const teal = (alpha: number) => [0, 0, 0.42, 0.93, 0.95, alpha * strong, styles.plain];
    return map.tiles.flatMap((tile) =>
      directions.flatMap((direction) => {
        const [sx, sz] = steps[direction];
        if (map.at(tile.x + sx, tile.z + sz)) return [];
        const [ax, az, bx, bz] = ends[direction];
        const [low, high] = side(tile, direction).map((h) => worldHeight(h) + 1.4);
        const at = (x: number, z: number, y: number, inward: number, up: number) => [
          cornerX(map, tile.x + x) - sx * inward,
          y + up,
          cornerZ(map, tile.z + z) - sz * inward,
        ];
        const strip = (inward: number, up: number, near: number, far: number) => {
          const [a, b] = [at(ax, az, low, 0, 0), at(bx, bz, high, 0, 0)];
          const [c, d] = [at(bx, bz, high, inward, up), at(ax, az, low, inward, up)];
          return [a, b, c, a, c, d].flatMap((point, index) => [
            ...point,
            ...teal([0, 1, 3].includes(index) ? near : far),
          ]);
        };
        return [...strip(wide, 0, 0.7, 0.4), ...strip(0, tall, 0.16, 0)];
      }),
    );
  }

  #propPlace({ at: [x, z], offset: [ox, oz] = [0, 0] }: PropPlacement): Vec3 {
    const [across, along] = [cornerX(this.map, x + 0.5 + ox), cornerZ(this.map, z + 0.5 + oz)];
    return [across, groundAt(this.map, across, along), along];
  }

  /**
   * Pictures that stand upright, spread along `right`: the farthest from the eye first. For the sun they lean away
   * from it with height, which leaves the shadow they throw where it is and keeps it off the picture itself.
   */
  #scenery(sheet: Sheet, right: Vec3, shade: boolean, eye: Vec3 = [0, 0, 0]): number[] {
    const sheetSide = 1024;
    return this.#scene
      .filter(({ prop }) => cutouts[prop.kind].sheet === sheet)
      .map((placed) => ({ ...placed, far: Math.hypot(...placed.at.map((value, axis) => value - eye[axis])) }))
      .sort((a, b) => b.far - a.far)
      .flatMap(({ prop, at: [x, y, z] }) => {
        const {
          rect: [left, top, end, bottom],
          width,
          sway = 0,
        } = cutouts[prop.kind];
        const wide = width * (prop.scale ?? 1);
        const tall = (wide * (bottom - top)) / (end - left);
        const gust = Math.sin(
          x * 0.0052 + z * 0.0021 - this.time * 1.7 + Math.sin(z * 0.0043 + this.time * 0.31) * 1.7,
        );
        const lean = sway * (1.4 * gust + 0.5 * Math.sin(this.time * 2.9 + x));
        const corner = (across: number, up: number) => {
          const along = across * wide + up * lean;
          const back = shade ? up * tall * (sway ? 1.35 : 0.3) : 0;
          // Set a little into the ground, so no gap shows under a picture's own ragged foot.
          const height = y + (up - 0.04) * tall;
          return [x + right[0] * along - sun[0] * back, height - sun[1] * back, z + right[2] * along - sun[2] * back];
        };
        const corners = [corner(-0.5, 1), corner(0.5, 1), corner(0.5, 0), corner(-0.5, 0)];
        const uvs = [
          [left, top],
          [end, top],
          [end, bottom],
          [left, bottom],
        ];
        // Its leaves stir at the top, and its foot is still.
        const stir = [sway * 0.6, sway * 0.6, 0, 0];
        return [0, 1, 2, 0, 2, 3].flatMap((index) => [
          ...corners[index],
          uvs[index][0] / sheetSide,
          uvs[index][1] / sheetSide,
          1,
          1,
          1,
          stir[index],
          styles.picture,
        ]);
      });
  }

  /** Each is a solid of its own: a rim, the sides down to it, and a top that is lighter toward its tip. */
  #arrowFaces(): number[] {
    const shape = [
      [0, 44],
      [36, 4],
      [15, 4],
      [15, -24],
      [-15, -24],
      [-15, 4],
      [-36, 4],
    ];
    const faces = [0, 1, 6, 2, 3, 4, 2, 4, 5];
    const thick = 9;
    return this.arrows.flatMap(({ at: [x, y, z], yaw, chosen }) => {
      const [sin, cos] = [Math.sin((yaw * Math.PI) / 180), Math.cos((yaw * Math.PI) / 180)];
      const size = chosen ? 1.28 : 0.86;
      const sways = chosen ? Math.sin(this.time * 6) * 7 : 0;
      const [tip, tail, wall, rim]: Colour[] = chosen
        ? [
            [1, 0.95, 0.55, 1],
            [1, 0.66, 0.1, 1],
            [0.62, 0.32, 0.02, 1],
            [1, 1, 0.94, 1],
          ]
        : [
            [0.62, 0.86, 1, 0.95],
            [0.16, 0.44, 0.95, 0.95],
            [0.05, 0.16, 0.46, 0.95],
            [0.03, 0.08, 0.26, 0.9],
          ];
      const put = ([across, along]: number[], up: number, colour: Colour, out = 0) => {
        const [wide, far] = [across * size + Math.sign(across) * out, along * size + (along > 0 ? out : -out) + sways];
        return [x + cos * wide + sin * far, y + up, z - sin * wide + cos * far, 0, 0, ...colour, styles.plain];
      };
      const under = faces.flatMap((index) => put(shape[index], -0.6, rim, 5));
      const sides = shape.flatMap((from, index) => {
        const to = shape[(index + 1) % shape.length];
        const [a, b, c, d] = [put(from, 0, wall), put(to, 0, wall), put(to, thick, wall), put(from, thick, wall)];
        return [a, b, c, a, c, d].flat();
      });
      const top = faces.flatMap((index) => put(shape[index], thick, shape[index][1] > 0 ? tip : tail));
      return [...under, ...sides, ...top];
    });
  }
}
