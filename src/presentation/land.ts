import { directions, side, steps, type FieldMap, type Ground } from "../tactics/map.ts";
import { cornerX, cornerZ, tileSize, worldHeight } from "./space.ts";

/** How far the land around the field goes, in tiles, and the parts each tile's side is cut in for it. */
export const margin = 18;
const cuts = 3;
/** How far it lies under the tiles it comes up to, so that the edge of the field is seen. */
const lip = 13;
/** Where it has left the heights of the field behind for its own. */
const ownFrom = 950;

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

export type Land = {
  /** The corners of its cells: how many each way, and the height of each, row by row. */
  columns: number;
  rows: number;
  heights: Float32Array;
  /** Whether a cell is land, and not under a tile of the field. */
  open(column: number, row: number): boolean;
  at(x: number, z: number): number;
  /** What the ground is at any point of the world, on the field and off it. */
  groundAt(x: number, z: number): Ground;
};
const lands = new WeakMap<FieldMap, Land>();

/** The land a field lies in. It goes on from the field's own edges at their height, and rolls away into hills. */
export function landOf(map: FieldMap): Land {
  let land = lands.get(map);
  if (!land) lands.set(map, (land = shape(map)));
  return land;
}
export const landAt = (map: FieldMap, x: number, z: number) => landOf(map).at(x, z);

function shape(map: FieldMap): Land {
  const cell = tileSize / cuts;
  const [left, top] = [cornerX(map, -margin), cornerZ(map, -margin)];
  const [columns, rows] = [map.width, map.depth].map((tiles) => (tiles + margin * 2) * cuts + 1);
  const tileAt = (x: number, z: number) =>
    map.at(Math.floor(x / tileSize + map.width / 2), Math.floor(z / tileSize + map.depth / 2));
  // The heights along the outline of the field, which the land takes up. A stream is cut into it on its own.
  const outline = map.tiles.flatMap((tile) =>
    directions.flatMap((direction) => {
      const [sx, sz] = steps[direction];
      if (tile.ground === "water" || map.at(tile.x + sx, tile.z + sz)) return [];
      const [a, b] = side(tile, direction).map(worldHeight);
      return [-0.33, 0, 0.33].map((along) => ({
        x: cornerX(map, tile.x + 0.5 + sx * 0.5 + (sx ? 0 : along)),
        z: cornerZ(map, tile.z + 0.5 + sz * 0.5 + (sz ? 0 : along)),
        y: (a + b) / 2,
      }));
    }),
  );
  const ways = map.beyond.map(({ ground, wide, points }) => ({
    ground,
    half: (wide * tileSize) / 2,
    points: points.map(([x, z]) => [cornerX(map, x), cornerZ(map, z)] as const),
  }));
  /** How far a point is from the middle of a way. */
  const awayFrom = (points: readonly (readonly [number, number])[], x: number, z: number) =>
    points.slice(1).reduce((least, [bx, bz], index) => {
      const [ax, az] = points[index];
      const [dx, dz] = [bx - ax, bz - az];
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
      return Math.min(least, Math.hypot(ax + dx * t - x, az + dz * t - z));
    }, Infinity);
  const wander = (x: number, z: number) => Math.sin(x * 0.021 + z * 0.013) * 9 + Math.sin(z * 0.034 - x * 0.017) * 7;

  const heights = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const [x, z] = [left + column * cell, top + row * cell];
      const touching = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => tileAt(x + sx, z + sz)));
      const under = touching.filter((tile) => tile !== undefined);
      const index = row * columns + column;
      if (under.length) {
        // It comes up to the lowest of the tiles that meet here.
        const tops = under.map((tile) => {
          const [nw, ne, , sw] = tile.corners;
          const [u, v] = [x / tileSize + map.width / 2 - tile.x, z / tileSize + map.depth / 2 - tile.z];
          return worldHeight(nw + (ne - nw) * u + (sw - nw) * v) - (tile.ground === "water" ? 0 : lip);
        });
        heights[index] = Math.min(...tops);
        continue;
      }
      let [sum, whole, near] = [0, 0, Infinity];
      for (const edge of outline) {
        const away = Math.hypot(edge.x - x, edge.z - z);
        const weight = 1 / away ** 3;
        sum += edge.y * weight;
        whole += weight;
        near = Math.min(near, away);
      }
      const hills =
        70 +
        62 * Math.sin(x * 0.0021 + 1.3) * Math.cos(z * 0.0024 - 0.6) +
        34 * Math.sin(x * 0.0052 - z * 0.0043 + 2.1);
      let height = sum / whole - lip + (hills - sum / whole) * smooth(40, ownFrom, near);
      height += (Math.sin(x * 0.019 + z * 0.007) + Math.sin(z * 0.023 - x * 0.011)) * 5 * smooth(0, 200, near);
      for (const { ground, half, points } of ways) {
        if (ground !== "water") continue;
        const away = awayFrom(points, x, z) + wander(x, z) * smooth(0, 150, near);
        height += (worldHeight(0) - height) * (1 - smooth(half * 0.75, half * 0.75 + 90, away));
      }
      // Its own edge goes down into the prairie.
      const rim = Math.min(column, row, columns - 1 - column, rows - 1 - row) * cell;
      heights[index] = -8 + (Math.max(6, height) + 8) * smooth(0, 700, rim);
    }

  const at = (x: number, z: number) => {
    const [across, along] = [(x - left) / cell, (z - top) / cell];
    const [column, row] = [Math.floor(across), Math.floor(along)];
    if (column < 0 || row < 0 || column >= columns - 1 || row >= rows - 1) return 0;
    const [u, v] = [across - column, along - row];
    const from = row * columns + column;
    const upper = heights[from] + (heights[from + 1] - heights[from]) * u;
    const lower = heights[from + columns] + (heights[from + columns + 1] - heights[from + columns]) * u;
    return Math.max(0, upper + (lower - upper) * v);
  };
  const open = (column: number, row: number) =>
    !map.at(Math.floor(column / cuts) - margin, Math.floor(row / cuts) - margin);
  const groundAt = (x: number, z: number): Ground => {
    const tile = tileAt(x, z);
    if (tile) return tile.ground;
    return ways.find(({ half, points }) => awayFrom(points, x, z) + wander(x, z) < half)?.ground ?? "grass";
  };
  return { columns, rows, heights, open, at, groundAt };
}
