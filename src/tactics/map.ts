// The battlefield as rules see it: tiles, heights in h, and ramps. Nothing here draws.

/** North is -z, east is +x. The order is clockwise seen from above. */
export const directions = ["n", "e", "s", "w"] as const;
export type Direction = (typeof directions)[number];
export const steps: Record<Direction, readonly [x: number, z: number]> = {
  n: [0, -1],
  e: [1, 0],
  s: [0, 1],
  w: [-1, 0],
};
export const opposite = (direction: Direction): Direction => directions[(directions.indexOf(direction) + 2) % 4];

export type Ground = "grass" | "track" | "earth" | "water";
const grounds: Record<string, Ground> = { g: "grass", p: "track", d: "earth", w: "water" };
/** Marks a place the field does not reach. */
const off = ".";

/** The corners of a tile's top, in h: north-west, north-east, south-east, south-west. */
export type Corners = readonly [nw: number, ne: number, se: number, sw: number];
export type Tile = {
  x: number;
  z: number;
  /** The height of its lowest edge, in h. */
  height: number;
  ground: Ground;
  ramp?: Direction;
  corners: Corners;
  blocked: boolean;
};
export type PropPlacement = {
  kind: string;
  at: [x: number, z: number];
  offset?: [x: number, z: number];
  scale?: number;
  blocks?: boolean;
};
/** A stream or a track on its way out of the field, where it is only to be seen: a line of points, in tiles. */
export type Way = { ground: "water" | "track"; wide: number; points: [x: number, z: number][] };
/** How a field is lit: what its light is multiplied by, and whether the meadow's weather is over it. */
export type Mood = { light: [red: number, green: number, blue: number]; weather: boolean };
export type MapData = {
  name: string;
  heights: string[];
  ground: string[];
  ramps: string[];
  props: PropPlacement[];
  beyond?: Way[];
  mood?: Partial<Mood>;
};
export type FieldMap = {
  name: string;
  width: number;
  depth: number;
  /** The tiles of the field, which may have any outline. */
  tiles: Tile[];
  props: PropPlacement[];
  beyond: Way[];
  mood: Mood;
  at(x: number, z: number): Tile | undefined;
};

export function readMap(data: MapData): FieldMap {
  const heights = data.heights.map((row) => row.trim().split(/\s+/).map(Number));
  const depth = heights.length;
  const width = heights[0]?.length ?? 0;
  for (const [name, rows] of [
    ["heights", heights],
    ["ground", data.ground],
    ["ramps", data.ramps],
  ] as const)
    if (rows.length !== depth || rows.some((row) => row.length !== width))
      throw new Error(`${data.name}: ${name} is not ${width} by ${depth} tiles.`);
  const blocked = new Set(data.props.filter((prop) => prop.blocks).map(({ at }) => at.join()));
  const cells = heights.flatMap((row, z) =>
    row.map((height, x): Tile | undefined => {
      const letter = data.ground[z][x];
      if (letter === off) return undefined;
      const ground = grounds[letter];
      if (!ground || !Number.isFinite(height)) throw new Error(`${data.name}: tile ${x},${z} is not readable.`);
      const mark = data.ramps[z][x];
      const ramp = directions.find((direction) => direction === mark);
      const [dx, dz] = ramp ? steps[ramp] : [0, 0];
      // A ramp climbs to the tile it leads to.
      const top = ramp ? heights[z + dz]?.[x + dx] : height;
      if (top === undefined || top < height || (ramp && top === height))
        throw new Error(`${data.name}: the ramp at ${x},${z} leads to nothing higher.`);
      const corners: Corners = [
        ramp === "n" || ramp === "w" ? top : height,
        ramp === "n" || ramp === "e" ? top : height,
        ramp === "s" || ramp === "e" ? top : height,
        ramp === "s" || ramp === "w" ? top : height,
      ];
      return { x, z, height, ground, ramp, corners, blocked: blocked.has(`${x},${z}`) };
    }),
  );
  const at = (x: number, z: number) => (x >= 0 && z >= 0 && x < width && z < depth ? cells[z * width + x] : undefined);
  const tiles = cells.filter((tile) => tile !== undefined);
  return { name: data.name, width, depth, tiles, props: data.props, beyond: data.beyond ?? [], mood: { light: [1, 1, 1], weather: true, ...data.mood }, at };
}

/** Where a unit is: the tile it stands on, or the north-west one of those it takes up. */
export type Place = { x: number; z: number; size?: number };
/** Every tile's place that a unit takes up. */
export const places = ({ x, z, size = 1 }: Place) =>
  Array.from({ length: size * size }, (_, index) => ({ x: x + (index % size), z: z + Math.floor(index / size) }));
export const covers = ({ x, z, size = 1 }: Place, at: { x: number; z: number }) =>
  at.x >= x && at.z >= z && at.x < x + size && at.z < z + size;
export const middle = ({ x, z, size = 1 }: Place) => ({ x: x + (size - 1) / 2, z: z + (size - 1) / 2 });
/** How many steps lie between two units, from the nearest tiles of each. */
export function distance(a: Place, b: Place) {
  const gap = (from: number, wide = 1, to: number, broad = 1) =>
    Math.max(0, to - (from + wide - 1), from - (to + broad - 1));
  return gap(a.x, a.size, b.x, b.size) + gap(a.z, a.size, b.z, b.size);
}
/** The most the ground may rise under a unit that stands on more than one tile, in h. */
const unevenness = 2;
/** How high a unit stands at a place, in h, or nothing where it cannot. A large one stands on its highest tile. */
export function footing(map: FieldMap, place: Place): number | undefined {
  const under = places(place).map(({ x, z }) => map.at(x, z));
  if (under.some((tile) => !tile || tile.blocked)) return undefined;
  const heights = under.map((tile) => standing(tile!));
  const top = Math.max(...heights);
  return top - Math.min(...heights) > unevenness ? undefined : top;
}

/** Where a unit's feet are on a tile, in h: the middle of its top. */
export const standing = ({ corners }: Tile) => (corners[0] + corners[2]) / 2;

/** The two corners of one side of a tile, clockwise. */
export function side({ corners: [nw, ne, se, sw] }: Tile, direction: Direction): [number, number] {
  return direction === "n" ? [nw, ne] : direction === "e" ? [ne, se] : direction === "s" ? [se, sw] : [sw, nw];
}
/** The height at the middle of a side, where a unit crosses it. */
export const sideHeight = (tile: Tile, direction: Direction) =>
  (side(tile, direction)[0] + side(tile, direction)[1]) / 2;

/** The direction from one point to another, by the longer way. */
export function toward(from: Place, to: Place): Direction {
  const [a, b] = [middle(from), middle(to)];
  const [x, z] = [b.x - a.x, b.z - a.z];
  return Math.abs(x) > Math.abs(z) ? (x > 0 ? "e" : "w") : z > 0 ? "s" : "n";
}
