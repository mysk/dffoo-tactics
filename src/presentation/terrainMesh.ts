import { directions, opposite, side, steps, type Direction, type FieldMap, type Tile } from "../tactics/map.ts";
import { landOf, margin } from "./land.ts";
import { cornerX, cornerZ, levelHeight, tileSize, worldHeight } from "./space.ts";

/** Floats a vertex: position 3, normal 3, texture 2, shade 1, and how far under the turf it is (-1 on a top). */
export const terrainStride = 10;

/** The corners a side runs between, as [x, z] from the tile's north-west, in the order `side` gives heights. */
const ends: Record<Direction, readonly [readonly [number, number], readonly [number, number]]> = {
  n: [
    [0, 0],
    [1, 0],
  ],
  e: [
    [1, 0],
    [1, 1],
  ],
  s: [
    [1, 1],
    [0, 1],
  ],
  w: [
    [0, 1],
    [0, 0],
  ],
};

/** Builds the ground: each tile's top, a cliff wherever that beside it is lower, and the land around the field. */
export function buildTerrain(map: FieldMap): Float32Array<ArrayBuffer> {
  const out: number[] = [];
  const triangles = (...points: number[][]) => {
    for (const point of points) out.push(...point);
  };
  for (const tile of map.tiles) {
    const [x, z] = [cornerX(map, tile.x), cornerZ(map, tile.z)];
    const [nw, ne, , sw] = tile.corners;
    const [dx, dz] = [((ne - nw) * levelHeight) / tileSize, ((sw - nw) * levelHeight) / tileSize];
    const length = Math.hypot(dx, 1, dz);
    // The top is cut in four by four, so the shade under a cliff stays close to it.
    const cuts = 4;
    const point = (i: number, j: number) => {
      const [u, v] = [i / cuts, j / cuts];
      const y = worldHeight(nw + (ne - nw) * u + (sw - nw) * v);
      return [
        x + u * tileSize,
        y,
        z + v * tileSize,
        -dx / length,
        1 / length,
        -dz / length,
        u,
        v,
        shadeAt(map, tile, u, v),
        -1,
      ];
    };
    for (let j = 0; j < cuts; j++)
      for (let i = 0; i < cuts; i++) {
        const [a, b, c, d] = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)];
        triangles(a, d, c, a, c, b);
      }
    for (const direction of directions) {
      const [first, last] = ends[direction];
      const [sx, sz] = steps[direction];
      const [topFirst, topLast] = side(tile, direction).map(worldHeight);
      const beside = map.at(tile.x + sx, tile.z + sz);
      // The neighbour's side runs the other way. The edge of the board goes down into the prairie.
      const [lowLast, lowFirst] = beside ? side(beside, opposite(direction)).map(worldHeight) : [-4, -4];
      if (topFirst <= lowFirst && topLast <= lowLast) continue;
      const wall = ([u, v]: readonly [number, number], y: number, top: number, bottom: number) => {
        const [wx, wz] = [x + u * tileSize, z + v * tileSize];
        const dark = 1 - 0.35 * Math.min(1, (top - y) / Math.max(90, top - bottom));
        return [wx, y, wz, sx, 0, sz, (wx * Math.abs(sz) + wz * Math.abs(sx)) / 330, y / 330, dark, top - y];
      };
      const [a, b] = [wall(first, topFirst, topFirst, lowFirst), wall(last, topLast, topLast, lowLast)];
      const c = wall(last, Math.min(lowLast, topLast), topLast, lowLast);
      const d = wall(first, Math.min(lowFirst, topFirst), topFirst, lowFirst);
      triangles(a, b, c, a, c, d);
    }
  }
  layLand(map, triangles);
  return Float32Array.from(out);
}

function layLand(map: FieldMap, triangles: (...points: number[][]) => void) {
  const { columns, rows, heights, open } = landOf(map);
  const cell = ((map.width + margin * 2) * tileSize) / (columns - 1);
  const [left, top] = [cornerX(map, -margin), cornerZ(map, -margin)];
  const height = (column: number, row: number) =>
    heights[Math.max(0, Math.min(rows - 1, row)) * columns + Math.max(0, Math.min(columns - 1, column))];
  const point = (column: number, row: number) => {
    const [dx, dz] = [
      (height(column + 1, row) - height(column - 1, row)) / (2 * cell),
      (height(column, row + 1) - height(column, row - 1)) / (2 * cell),
    ];
    const long = Math.hypot(dx, 1, dz);
    const [x, z] = [left + column * cell, top + row * cell];
    return [x, height(column, row), z, -dx / long, 1 / long, -dz / long, 0, 0, 1, -1];
  };
  for (let row = 0; row < rows - 1; row++)
    for (let column = 0; column < columns - 1; column++) {
      if (!open(column, row)) continue;
      const [a, b] = [point(column, row), point(column + 1, row)];
      const [c, d] = [point(column + 1, row + 1), point(column, row + 1)];
      triangles(a, d, c, a, c, b);
    }
}

/** How lit a point of a top is: darker along the foot of a cliff that rises from it. */
function shadeAt(map: FieldMap, tile: Tile, u: number, v: number): number {
  let shade = 1;
  for (const direction of directions) {
    const beside = map.at(tile.x + steps[direction][0], tile.z + steps[direction][1]);
    if (!beside) continue;
    const rise = Math.max(...side(beside, opposite(direction))) - Math.max(...side(tile, direction));
    if (rise <= 0) continue;
    const away = direction === "n" ? v : direction === "s" ? 1 - v : direction === "w" ? u : 1 - u;
    shade *= 1 - 0.42 * Math.min(1, rise / 3) * Math.max(0, 1 - away / 0.38);
  }
  return shade;
}
