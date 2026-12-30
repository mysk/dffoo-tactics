import type { Vec3 } from "@memoriaengine/runtime";
import {
  footing,
  middle,
  standing,
  steps,
  type Direction,
  type FieldMap,
  type Place,
  type Tile,
} from "../tactics/map.ts";
import { landAt } from "./land.ts";

/** A tile's side, and the height of one h, in the world's units. */
export const tileSize = 120;
export const levelHeight = 38;
/** How far a tile of height 0 stands over the prairie the board is set on. */
const boardLift = 26;

export const worldHeight = (h: number) => boardLift + h * levelHeight;
export const cornerX = (map: FieldMap, x: number) => (x - map.width / 2) * tileSize;
export const cornerZ = (map: FieldMap, z: number) => (z - map.depth / 2) * tileSize;

/** Where a unit's feet are on a tile. */
export const tileCentre = (map: FieldMap, tile: Tile): Vec3 => [
  cornerX(map, tile.x + 0.5),
  worldHeight(standing(tile)),
  cornerZ(map, tile.z + 0.5),
];

/** Where a unit's feet are that may take up several tiles. */
export function placeCentre(map: FieldMap, place: Place): Vec3 {
  const { x, z } = middle(place);
  return [cornerX(map, x + 0.5), worldHeight(footing(map, place) ?? 0), cornerZ(map, z + 0.5)];
}

/** The turn about Y, in degrees, that faces a character along a direction: unturned it faces +z. */
export const facingYaw = (direction: Direction) =>
  (Math.atan2(steps[direction][0], steps[direction][1]) * 180) / Math.PI;

/** The tile whose top a ray lands on first. */
export function tileAlong(map: FieldMap, eye: Vec3, ray: Vec3): Tile | undefined {
  let best: Tile | undefined;
  let nearest = Infinity;
  for (const tile of map.tiles) {
    const [x, z] = [cornerX(map, tile.x), cornerZ(map, tile.z)];
    const [nw, ne, , sw] = tile.corners.map(worldHeight);
    // A tile's top is a plane: a ramp climbs along one side only.
    const [slopeX, slopeZ] = [(ne - nw) / tileSize, (sw - nw) / tileSize];
    const falling = ray[1] - slopeX * ray[0] - slopeZ * ray[2];
    if (falling >= 0) continue;
    const t = (nw + slopeX * (eye[0] - x) + slopeZ * (eye[2] - z) - eye[1]) / falling;
    const [u, v] = [(eye[0] + ray[0] * t - x) / tileSize, (eye[2] + ray[2] * t - z) / tileSize];
    if (t <= 0 || t >= nearest || u < 0 || v < 0 || u > 1 || v > 1) continue;
    [best, nearest] = [tile, t];
  }
  return best;
}

/** The height of the ground at a point of the world. Off the board it is the land around it. */
export function groundAt(map: FieldMap, x: number, z: number): number {
  const [across, along] = [x / tileSize + map.width / 2, z / tileSize + map.depth / 2];
  const tile = map.at(Math.floor(across), Math.floor(along));
  if (!tile) return landAt(map, x, z);
  const [nw, ne, , sw] = tile.corners;
  return worldHeight(nw + (ne - nw) * (across - tile.x) + (sw - nw) * (along - tile.z));
}
