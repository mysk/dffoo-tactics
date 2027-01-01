import {
  directions,
  distance,
  footing,
  opposite,
  places,
  sideHeight,
  steps,
  type FieldMap,
  type Place,
  type Tile,
} from "./map.ts";

/** One that flies is stopped by no height, wades through nothing and goes over its foes. */
export type Mover = Place & { team: string; move: number; jump: number; flying?: boolean };
type Occupant = Place & { team: string };
/** A tile a unit can get to, what it costs, and the tile it is reached from. */
export type Reached = { tile: Tile; cost: number; from?: Reached };

/** How far up (or down, below zero) a unit steps between two tiles beside each other, in h. */
export function climb(from: Tile, to: Tile): number {
  const direction = directions.find((d) => from.x + steps[d][0] === to.x && from.z + steps[d][1] === to.z);
  if (!direction) throw new Error("The tiles are not beside each other.");
  return sideHeight(to, opposite(direction)) - sideHeight(from, direction);
}

const taken = (units: readonly Place[]) => units.flatMap((unit) => places(unit).map(({ x, z }) => `${x},${z}`));

/** Wading costs a step more. */
const enterCost = (tile: Tile) => (tile.ground === "water" ? 2 : 1);

/**
 * Every tile a unit can walk through, cheapest way first. It passes its own side and not the other, and climbs or
 * drops no more than its jump between two tiles.
 */
export function explore(map: FieldMap, mover: Mover, others: readonly Occupant[], limit = mover.move): Reached[] {
  const start = map.at(mover.x, mover.z);
  if (!start) return [];
  const { size = 1 } = mover;
  const foes = new Set(taken(others.filter(({ team }) => team !== mover.team)));
  const rise = (from: Tile, to: Tile) =>
    size === 1 ? climb(from, to) : footing(map, { ...to, size })! - (footing(map, { ...from, size }) ?? 0);
  const best = new Map<Tile, Reached>([[start, { tile: start, cost: 0 }]]);
  const open = [best.get(start)!];
  const done: Reached[] = [];
  while (open.length) {
    open.sort((a, b) => a.cost - b.cost);
    const here = open.shift()!;
    if (best.get(here.tile) !== here) continue;
    done.push(here);
    for (const direction of directions) {
      const tile = map.at(here.tile.x + steps[direction][0], here.tile.z + steps[direction][1]);
      if (!tile || footing(map, { ...tile, size }) === undefined) continue;
      if (!mover.flying && taken([{ ...tile, size }]).some((place) => foes.has(place))) continue;
      if (!mover.flying && Math.abs(rise(here.tile, tile)) > mover.jump) continue;
      const cost = here.cost + (mover.flying ? 1 : enterCost(tile));
      if (cost > limit || cost >= (best.get(tile)?.cost ?? Infinity)) continue;
      const reached = { tile, cost, from: here };
      best.set(tile, reached);
      open.push(reached);
    }
  }
  return done;
}

/** The tiles a unit can end its move on: those it can get to that no one stands on. */
export function destinations(map: FieldMap, mover: Mover, others: readonly Occupant[]): Reached[] {
  const { size } = mover;
  const full = new Set(taken(others));
  return explore(map, mover, others).filter(
    ({ tile }) =>
      (tile.x !== mover.x || tile.z !== mover.z) && !taken([{ ...tile, size }]).some((place) => full.has(place)),
  );
}

/** The tiles from where a unit stands to one it reaches, both included. */
export function pathTo(reached: Reached): Tile[] {
  const path: Tile[] = [];
  for (let at: Reached | undefined = reached; at; at = at.from) path.unshift(at.tile);
  return path;
}

/**
 * Where a unit goes to close on the nearest of its foes: the destination with the least way left to a tile beside
 * one. Nothing where it is beside one already or can get no nearer.
 */
export function approach(map: FieldMap, mover: Mover, others: readonly Occupant[]): Reached | undefined {
  const foes = others.filter(({ team }) => team !== mover.team);
  const left = (from: { x: number; z: number }) => {
    const ways = explore(map, { ...mover, x: from.x, z: from.z }, others, Infinity);
    return Math.min(
      Infinity,
      ...ways
        .filter(({ tile }) => foes.some((foe) => distance(foe, { ...tile, size: mover.size }) === 1))
        .map(({ cost }) => cost),
    );
  };
  let best: Reached | undefined;
  let least = left(mover);
  if (least === 0) return undefined;
  for (const reached of destinations(map, mover, others)) {
    const way = left(reached.tile);
    if (way < least) [best, least] = [reached, way];
  }
  return best;
}
