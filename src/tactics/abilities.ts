// What units do to one another: who an ability reaches, what it does to them and what it costs. Nothing here draws.
import {
  covers,
  distance,
  footing,
  standing,
  toward,
  type Direction,
  type FieldMap,
  type Place,
  type Tile,
} from "./map.ts";

export { distance };

export const elements = ["wind", "ice", "dark", "holy"] as const;
export type Element = (typeof elements)[number];
/** What lasts on a unit, by the number of its own turns it still has. */
const statuses = {
  poison: "Poison",
  malison: "Malison",
  sharp: "Weak Damage Up",
  shout: "Shout",
  galvanize: "Galvanize",
  attackUp: "Attack Up",
  enervate: "Enervate",
  bravery: "Bravery",
  sure: "Debuff Success Up",
  paralyze: "Paralyze",
  haste: "Haste",
  brace: "Brace",
};
export type Status = keyof typeof statuses;
export type Statuses = Partial<Record<Status, number>>;
export const statusNames: Record<Status, string> = statuses;
/** How much more damage a unit deals under each of these, and how much more it takes. They add up. */
const deals: Statuses = { shout: 0.3, galvanize: 0.15, attackUp: 0.2, bravery: 0.2, sure: 0.15 };
const takes: Statuses = { malison: 0.25, enervate: 0.2, brace: -0.4 };
const sum = (shares: Statuses, borne: Statuses) =>
  Object.entries(shares).reduce((whole, [status, share]) => whole + (borne[status as Status] ? share : 0), 1);

export type Ability = {
  id: string;
  name: string;
  note: string;
  mp: number;
  /** How many tiles away its target may be, and how many h above or below. Nothing for one that is not aimed. */
  range?: number;
  reach?: number;
  /** How far round its target it strikes other foes, and the share of its damage they take. */
  spread?: { tiles: number; share: number };
  /** Its damage, as a share of the power of who uses it. */
  power?: number;
  element?: Element;
  leaves?: { status: Status; turns: number };
  /** One that is not aimed goes to the whole party, or to its user alone. */
  own?: boolean;
  /** The CT it takes from each one it strikes, which puts off their next turns. */
  delay?: number;
  /** It paralyses while its user has Debuff Success Up. */
  numbs?: boolean;
  /** The share of the damage it deals that comes back to its user as HP. */
  drains?: number;
  /** It is not aimed: it strikes everyone this near its user, of either side. */
  around?: number;
};

const shantotto: Ability[] = [
  { id: "attack", name: "Attack", note: "A bolt from the staff", mp: 0, range: 3, reach: 6, power: 1 },
  {
    id: "aero",
    name: "Elemental Magic: Aero",
    note: "Three blades of wind",
    mp: 8,
    range: 4,
    reach: 10,
    power: 1.4,
    element: "wind",
  },
  {
    id: "bio",
    name: "Dark Magic: Bio",
    note: "Dark. Poisons for 3 turns",
    mp: 8,
    range: 4,
    reach: 10,
    power: 1.2,
    element: "dark",
    leaves: { status: "poison", turns: 3 },
  },
  {
    id: "malison",
    name: "Divine Malison",
    note: "Holy. More damage taken for 2 turns",
    mp: 14,
    range: 4,
    reach: 10,
    power: 1.8,
    element: "holy",
    leaves: { status: "malison", turns: 2 },
  },
  {
    id: "weak",
    name: "Weak Damage Up",
    note: "Party strikes weaknesses harder for 3 turns",
    mp: 10,
    leaves: { status: "sharp", turns: 3 },
  },
  {
    id: "scythe",
    name: "Salvation Scythe",
    note: "Dark. Foes within 2 tiles of the target",
    mp: 24,
    range: 3,
    reach: 10,
    spread: { tiles: 2, share: 1 },
    power: 2,
    element: "dark",
  },
  {
    id: "vidohunir",
    name: "Vidohunir",
    note: "Dark. Half to foes within 3 tiles",
    mp: 40,
    range: 5,
    reach: 14,
    spread: { tiles: 3, share: 0.5 },
    power: 3.6,
    element: "dark",
  },
];
const ramza: Ability[] = [
  { id: "ramza-attack", name: "Attack", note: "A blow with the sword", mp: 0, range: 1, reach: 3, power: 1 },
  {
    id: "shout",
    name: "Shout",
    note: "Self: 30% more damage for 5 turns",
    mp: 8,
    own: true,
    leaves: { status: "shout", turns: 5 },
  },
  {
    id: "galvanize",
    name: "Galvanize",
    note: "Party: 15% more damage for 6 turns",
    mp: 12,
    leaves: { status: "galvanize", turns: 6 },
  },
  {
    id: "enervate",
    name: "Enervate",
    note: "Melee. The target takes 20% more for 6 turns",
    mp: 12,
    range: 2,
    reach: 3,
    power: 1.5,
    leaves: { status: "enervate", turns: 6 },
  },
  {
    id: "attack-up",
    name: "Attack Up",
    note: "Self: 20% more damage for 2 turns",
    mp: 4,
    own: true,
    leaves: { status: "attackUp", turns: 2 },
  },
  {
    id: "icebrand",
    name: "Icebrand – Storming Winter",
    note: "Ice. Foes within 2 tiles, whose turns come later",
    mp: 24,
    range: 3,
    reach: 10,
    spread: { tiles: 2, share: 1 },
    power: 1.8,
    element: "ice",
    delay: 40,
  },
  {
    id: "ultima",
    name: "Ultima",
    note: "Foes within 3 tiles of the target",
    mp: 36,
    range: 4,
    reach: 14,
    spread: { tiles: 3, share: 1 },
    power: 2.4,
  },
];
const agrias: Ability[] = [
  { id: "agrias-attack", name: "Attack", note: "A blow with the sword", mp: 0, range: 1, reach: 3, power: 1 },
  {
    id: "pride",
    name: "Knight's Pride",
    note: "Party: 20% more damage for 6 turns",
    mp: 14,
    leaves: { status: "bravery", turns: 6 },
  },
  {
    id: "judgment",
    name: "Judgment Blade",
    note: "Holy. Foes within 1 tile. Can paralyse",
    mp: 12,
    range: 3,
    reach: 8,
    spread: { tiles: 1, share: 1 },
    power: 1.3,
    element: "holy",
    numbs: true,
  },
  {
    id: "hallowed",
    name: "Hallowed Bolt",
    note: "Holy. Foes within 1 tile of the target",
    mp: 18,
    range: 4,
    reach: 10,
    spread: { tiles: 1, share: 1 },
    power: 1.8,
    element: "holy",
  },
  {
    id: "sure",
    name: "Debuff Success Attack Up",
    note: "Self: Judgment Blade paralyses, 15% more damage",
    mp: 4,
    own: true,
    leaves: { status: "sure", turns: 3 },
  },
  {
    id: "ruination",
    name: "Divine Ruination",
    note: "Holy. Foes within 2 tiles of the target",
    mp: 34,
    range: 3,
    reach: 10,
    spread: { tiles: 2, share: 1 },
    power: 2.6,
    element: "holy",
  },
];
const goblin: Ability[] = [
  { id: "goblin-attack", name: "Attack", note: "A slash with the claws", mp: 0, range: 1, reach: 3, power: 1 },
  { id: "strike", name: "Strike", note: "A leap onto its foe", mp: 8, range: 2, reach: 4, power: 1.5 },
];
const skeleton: Ability[] = [
  { id: "laceration", name: "Laceration", note: "A cut", mp: 0, range: 1, reach: 3, power: 1 },
  {
    id: "blood-sword",
    name: "Blood Sword",
    note: "Dark. Heals for half of the damage",
    mp: 10,
    range: 2,
    reach: 4,
    power: 1.4,
    element: "dark",
    drains: 0.5,
  },
  {
    id: "brace",
    name: "Brace",
    note: "Self: 40% less damage taken for 2 turns",
    mp: 6,
    own: true,
    leaves: { status: "brace", turns: 2 },
  },
];
const giant: Ability[] = [
  { id: "giant-attack", name: "Attack", note: "A blow of the great sword", mp: 0, range: 1, reach: 5, power: 1 },
  {
    id: "swing",
    name: "Leaping Swing",
    note: "Leaps onto a foe and strikes those beside it",
    mp: 12,
    range: 3,
    reach: 8,
    spread: { tiles: 1, share: 0.6 },
    power: 1.5,
  },
  {
    id: "haste",
    name: "Haste",
    note: "Self: turns come sooner for 3 turns",
    mp: 10,
    own: true,
    leaves: { status: "haste", turns: 3 },
  },
  {
    id: "flurry",
    name: "Flurry",
    note: "Foes within 1 tile of the target",
    mp: 20,
    range: 1,
    reach: 5,
    spread: { tiles: 1, share: 1 },
    power: 1.8,
  },
];
/** A skeleton that also poisons those who stand together. */
const wraith: Ability[] = [
  ...skeleton,
  {
    id: "miasma",
    name: "Miasma",
    note: "Dark. Poisons foes within 1 tile for 3 turns",
    mp: 12,
    range: 3,
    reach: 6,
    spread: { tiles: 1, share: 1 },
    power: 0.9,
    element: "dark",
    leaves: { status: "poison", turns: 3 },
  },
];
/** What a sapper does as its fuse runs out. It is in no one's list: nobody chooses it. */
export const blast: Ability = {
  id: "blast",
  name: "Self-Destruct",
  note: "Strikes everyone beside it, and fells it",
  mp: 0,
  around: 1,
  power: 2.4,
};
/** What each one can do, its plain attack first. */
export const skillsets: Record<
  "none" | "shantotto" | "ramza" | "agrias" | "goblin" | "skeleton" | "wraith" | "giant",
  readonly Ability[]
> = {
  none: [],
  goblin,
  skeleton,
  wraith,
  giant,
  shantotto,
  ramza,
  agrias,
};
export type Skillset = keyof typeof skillsets;
export const abilities: Record<string, Ability> = Object.fromEntries(
  [...Object.values(skillsets).flat(), blast].map((ability) => [ability.id, ability]),
);

/** What a unit takes half of: plain blows, which have no element, or those that have one. */
export const resistances = ["none", "blows", "elements"] as const;
export type Resistance = (typeof resistances)[number];
export const resisted = ({ element }: Ability, resists: Resistance = "none") =>
  resists === (element ? "elements" : "blows");

export type Fighter = Place & {
  team: string;
  facing: Direction;
  hp: number;
  mp: number;
  maxHp: number;
  power: number;
  weak: Element | "none";
  statuses: Statuses;
  resists?: Resistance;
  /** How many times over its next blows count, where its EX gauge is full. */
  boost?: number;
};
/** What a unit has gained each time its turn comes round. */
export const mpGain = 4;

/** The tiles an ability may be aimed at from where its user stands. */
export function aimable(map: FieldMap, user: Place, { range, reach = Infinity }: Ability): Tile[] {
  const from = footing(map, user);
  if (from === undefined || range === undefined) return [];
  return map.tiles.filter((tile) => {
    const away = distance(tile, user);
    return away > 0 && away <= range && !tile.blocked && Math.abs(standing(tile) - from) <= reach;
  });
}

/**
 * Whom an ability reaches when it is aimed at a tile: a foe there first, then those around it. One that is not
 * aimed reaches the whole of its user's side, or its user.
 */
export function struck<T extends Fighter>(user: T, ability: Ability, aim: Place, units: readonly T[]): T[] {
  if (ability.own) return [user];
  const living = units.filter(({ hp }) => hp > 0);
  const { around } = ability;
  if (around !== undefined) return living.filter((unit) => unit !== user && distance(unit, user) <= around);
  if (ability.range === undefined) return living.filter(({ team }) => team === user.team);
  const foes = living.filter(({ team }) => team !== user.team);
  const target = foes.find((foe) => covers(foe, aim));
  if (!target) return [];
  const { spread } = ability;
  return [target, ...foes.filter((foe) => foe !== target && spread && distance(foe, target) <= spread.tiles)];
}

const sides = { front: 1, side: 1.1, back: 1.25 };
/** Which side of a unit a blow lands on, by where it comes from. */
export function sideStruck(from: Place, target: Place & { facing: Direction }): keyof typeof sides {
  const comes = toward(target, from);
  if (comes === target.facing) return "front";
  return toward(from, target) === target.facing ? "back" : "side";
}

/** What an ability takes from one it reaches. The same each time, so what is shown before is what happens. */
export function damage(map: FieldMap, user: Fighter, ability: Ability, target: Fighter, first: boolean): number {
  if (!ability.power) return 0;
  const rise = (footing(map, user) ?? 0) - (footing(map, target) ?? 0);
  const above = 1 + Math.max(-0.2, Math.min(0.2, rise * 0.04));
  const weakness = ability.element && ability.element === target.weak ? (user.statuses.sharp ? 2 : 1.5) : 1;
  const share = first ? 1 : (ability.spread?.share ?? 1);
  const strength = user.power * ability.power * sum(deals, user.statuses) * sum(takes, target.statuses);
  const kept = (resisted(ability, target.resists) ? 0.5 : 1) * (user.boost ?? 1);
  return Math.max(1, Math.round(strength * sides[sideStruck(user, target)] * above * weakness * share * kept));
}

/** Shares a sum of damage out over hits by their weights, in whole numbers that come to the sum. */
export function shareOut(total: number, weights: readonly number[]): number[] {
  const whole = weights.reduce((sum, weight) => sum + weight, 0);
  let gone = 0;
  let given = 0;
  return weights.map((weight) => {
    gone += weight;
    const now = Math.round((total * gone) / whole) - given;
    given += now;
    return now;
  });
}

/** What an ability leaves on one it has struck, or on those it is for. */
export function left(user: Fighter, { leaves, numbs }: Ability): Ability["leaves"] {
  return numbs && user.statuses.sure ? { status: "paralyze", turns: 1 } : leaves;
}

/** A way an enemy may use its turn: where it goes, and what it does there to whom. */
export type Plan<R> = { reached?: R; ability?: Ability; aim?: Place; worth: number };

/**
 * What an enemy does with its turn, out of all it could: what does the most, or fells the most. `reached` is where
 * it may go. Without a foe it can get at it does nothing that needs one.
 */
export function plan<T extends Fighter, R extends { tile: Tile; cost: number }>(
  map: FieldMap,
  user: T,
  skills: readonly Ability[],
  reached: readonly R[],
  units: readonly T[],
): Plan<R> | undefined {
  let best: Plan<R> | undefined;
  const offer = (made: Plan<R>) => {
    if (made.worth > (best?.worth ?? 0)) best = made;
  };
  const able = skills.filter(({ mp }) => mp <= user.mp);
  for (const to of [undefined, ...reached]) {
    const there = to ? { ...user, x: to.tile.x, z: to.tile.z } : user;
    const all = units.map((unit) => (unit === user ? there : unit));
    for (const ability of able) {
      if (!ability.power) continue;
      for (const aim of aimable(map, there, ability)) {
        const hit = struck(there, ability, aim, all);
        if (!hit.length) continue;
        const worth = hit.reduce((sum, target, place) => {
          const from = { ...there, facing: toward(there, aim) };
          const taken = Math.min(target.hp, damage(map, from, ability, target, place === 0));
          return sum + taken + (taken >= target.hp ? 60 : 0);
        }, 0);
        // It walks no farther and spends no more than it is worth.
        offer({ reached: to, ability, aim, worth: worth - (to?.cost ?? 0) * 0.4 - ability.mp * 0.3 });
      }
    }
  }
  // It sees to itself where it can get at no one, or once it is badly hurt.
  const own = able.find(({ own, leaves }) => own && leaves && !user.statuses[leaves.status]);
  const hurt = user.hp < user.maxHp * 0.45 && own?.leaves?.status === "brace";
  if (own && (!best || (hurt && best.worth < 60))) return { ability: own, aim: user, worth: 1 };
  return best;
}

/** What poison takes as its bearer's turn begins. */
export const poisonDamage = ({ maxHp, statuses }: Fighter) => (statuses.poison ? Math.ceil(maxHp / 10) : 0);

/** A turn of its bearer's has gone: each status has one less. */
export function wearOff(unit: { statuses: Statuses }) {
  unit.statuses = Object.fromEntries(
    Object.entries(unit.statuses).flatMap(([status, turns]) => (turns > 1 ? [[status, turns - 1]] : [])),
  );
}
