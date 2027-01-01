import type { Vec3 } from "@memoriaengine/runtime";

/**
 * How each ability is shown, with the motions and effects the characters came with. The times are updates from the
 * start of the motion, as their own files have them. What was laid out there for a stage where the two sides stand
 * a set way apart is laid around the tile that is aimed at instead.
 */
export type Mount =
  /** A bone of the one who acts, by its number. */
  | { on: "actor"; bone: number }
  /** The head of its staff. */
  | { on: "staff" }
  /** A bone of each one struck. */
  | { on: "struck"; bone: number }
  /** The tile aimed at, seen from the one who acts: +z leads on past it. */
  | { on: "aim" };
type Placed = { effect: number; mount: Mount; offset?: Vec3; angles?: Vec3; scale?: number };
export type ShownEffect = Placed & {
  at: number;
  /** For how long it is let run. */
  for: number;
  /** It goes with what it is mounted on, turning with it or not. */
  follows?: "matrix" | "translation";
  /** What it has given off plays out once it is stopped. */
  fades?: boolean;
};
export type Bolt = { at: number; effect: number; mount: Mount; offset?: Vec3 };
export type Hit = {
  at: number;
  /** Its part of the damage. */
  weight: number;
  effect?: number;
  scale?: number;
  /** One that lands on nobody but the one aimed at. */
  alone?: boolean;
};
/** What the camera does from a time on, until the next. */
export type Shot = {
  at: number;
  /** What it looks at: the one who acts, or all of those struck. */
  on: "actor" | "struck";
  /**
   * Where it looks from. The one who acts is seen from in front, and those struck from behind them, so many degrees
   * round. It goes to the other side, or higher, where something is in the way.
   */
  side: number;
  pitch: number;
  distance: number;
  /** How much higher than the middle of the body it looks. */
  lift?: number;
  /** The degrees it goes round at each update, and the share of its distance it comes nearer by. */
  turns?: number;
  nears?: number;
  /** It is there at once. The others are moved to. */
  cut?: boolean;
};
export type ActionShow = {
  record: number;
  updates: number;
  effects: ShownEffect[];
  bolts?: Bolt[];
  hits: Hit[];
  /** The updates before the motion begins, where its sound is ahead of it by more than is common. */
  lead?: number;
  /** How near the camera comes, as a share of its distance. */
  close?: number;
  /** The scenery darkens around the one who acts, until the camera goes to those struck. */
  dims?: boolean;
  /** The camera's part in it. Without any it stays over the board and comes nearer. */
  shots?: Shot[];
  /** How far ahead the motion takes the body to its target, on the stage it was made for. */
  rush?: number;
  /** One that is held where it stands instead. */
  stays?: boolean;
  /** The motion it is held in as this one ends, while what it does still shows. */
  holds?: number;
};
/** The updates a bolt is in the air. */
export const flight = 12;
/** The bone a bolt flies to, and the one a blow is seen on. */
export const chest = 3;

const hand: Mount = { on: "actor", bone: 3 };
/** The joint that goes where the motion takes the body. */
const root: Mount = { on: "actor", bone: 1 };
const body: Mount = { on: "actor", bone: 0 };
const staff: Mount = { on: "staff" };
const aim: Mount = { on: "aim" };
const struck = (bone: number): Mount => ({ on: "struck", bone });
const chant: ShownEffect = { at: 5, for: 60, effect: 40, mount: hand };
const release = (at: number): ShownEffect => ({ at, for: 60, effect: 254, mount: hand, offset: [0, 0, 20] });
/** The scythe's cuts, each across the middle of the ground it is swung over. */
const cut = (at: number, z: number, turn: number): ShownEffect => ({
  at,
  for: 60,
  effect: 2588,
  mount: aim,
  offset: [0, 0, z],
  angles: [0, turn, 0],
});
/** The one who acts from before them, a little below their eyes, and the camera drawing in. */
const actor = (at: number, side = 32, more: Partial<Shot> = {}): Shot => ({
  at,
  on: "actor",
  side,
  pitch: 9,
  distance: 900,
  turns: 0.07,
  nears: 0.0012,
  cut: at > 0,
  ...more,
});
/** Those struck, over the shoulder of the one who acts. */
const foes = (at: number, distance = 1500, more: Partial<Shot> = {}): Shot => ({
  at,
  on: "struck",
  side: 34,
  pitch: 15,
  distance,
  turns: -0.07,
  nears: 0.0006,
  cut: true,
  ...more,
});
const sword: Mount = { on: "actor", bone: 15 };
/** What a unit is wrapped in as something good comes to it, and as something bad does. */
export const gains = 17;
export const suffers = 16;
const slash = { effect: 1, scale: 0.5 };
/** A ring of light on the ground, and the pillar that follows it, along the row of those struck. */
const row = (from: number, by: number, effect: number, lasts: (index: number) => number): ShownEffect[] =>
  [0, 1, -1].map((across, index) => ({
    at: from + index * by,
    for: lasts(index),
    effect,
    mount: aim,
    offset: [across * 110, 0, 0],
    angles: [0, 90, 0],
    scale: 0.5,
  }));
const every = (from: number, to: number, by: number, hit: Omit<Hit, "at">): Hit[] =>
  Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, index) => ({ at: from + index * by, ...hit }));

export const shows: Record<string, ActionShow> = {
  attack: {
    close: 0.62,
    record: 30,
    updates: 90,
    effects: [{ at: 21, for: 60, effect: 5, mount: staff }],
    bolts: [{ at: 21, effect: 6, mount: staff }],
    hits: [{ at: 33, weight: 1, effect: 1, scale: 0.8 }],
  },
  aero: {
    record: 54,
    updates: 152,
    effects: [chant, release(81), release(101), release(121)],
    bolts: [81, 101, 121].map((at) => ({ at, effect: 54, mount: hand, offset: [0, 0, 80] })),
    hits: every(93, 133, 20, { weight: 1, effect: 1, scale: 0.6 }),
    shots: [actor(0), foes(84, 1400)],
  },
  bio: {
    record: 52,
    updates: 152,
    effects: [chant, release(81), { at: 93, for: 60, effect: 9, mount: struck(chest) }],
    bolts: [{ at: 81, effect: 350, mount: hand }],
    hits: [{ at: 93, weight: 1 }],
    dims: true,
    shots: [actor(0, -32), foes(82, 1300)],
  },
  malison: {
    record: 56,
    updates: 186,
    effects: [
      chant,
      { at: 5, for: 120, effect: 293, mount: struck(0), scale: 0.8 },
      { at: 48, for: 120, effect: 294, mount: struck(0), scale: 0.6 },
      { at: 78, for: 120, effect: 294, mount: struck(0), scale: 0.75 },
    ],
    hits: [
      { at: 76, weight: 1, effect: 1, scale: 0.42 },
      { at: 106, weight: 1, effect: 1, scale: 0.42 },
      { at: 154, weight: 2, effect: 2, scale: 0.6 },
    ],
    dims: true,
    shots: [actor(0), foes(46, 1500, { lift: 20 })],
  },
  weak: {
    record: 59,
    updates: 110,
    effects: [{ at: 20, for: 60, effect: 1775, mount: body, scale: 0.7 }],
    hits: [{ at: 76, weight: 1, effect: gains }],
    shots: [actor(0), foes(68, 1700, { side: 180, pitch: 18 })],
  },
  scythe: {
    record: 71,
    updates: 300,
    effects: [
      { at: 10, for: 120, effect: 2491, mount: body, scale: 0.3 },
      { at: 31, for: 120, effect: 375, mount: { on: "actor", bone: 15 } },
      { at: 32, for: 190, effect: 2589, mount: { on: "actor", bone: 15 }, angles: [0, -90, 0], follows: "matrix" },
      { at: 90, for: 120, effect: 2587, mount: body, offset: [0, 60, 0], scale: 0.8 },
      cut(95, 0, 0),
      cut(105, -100, 60),
      cut(115, 100, -45),
      { at: 155, for: 120, effect: 2587, mount: body, offset: [0, 60, 0], scale: 0.8 },
      cut(160, 0, 180),
      cut(170, 100, 45),
      cut(180, -100, -80),
      { at: 223, for: 120, effect: 375, mount: { on: "actor", bone: 15 } },
    ],
    hits: [
      ...every(95, 125, 10, { weight: 1, effect: 1, scale: 0.6 }),
      { at: 150, weight: 1, effect: 1, scale: 0.6 },
      { at: 155, weight: 1, effect: 1, scale: 0.6 },
      { at: 160, weight: 1, effect: 1, scale: 0.6 },
      { at: 170, weight: 1, effect: 1, scale: 0.6 },
      { at: 180, weight: 5, effect: 107 },
    ],
    dims: true,
    shots: [actor(0), foes(90, 1800), foes(150, 1600, { side: -40, pitch: 11 })],
  },
  vidohunir: {
    record: 72,
    updates: 540,
    effects: [
      { at: 10, for: 120, effect: 2491, mount: body, scale: 0.3 },
      {
        at: 45,
        for: 315,
        effect: 2590,
        mount: { on: "actor", bone: 15 },
        offset: [0, 0, 67],
        follows: "matrix",
        fades: true,
      },
      { at: 105, for: 360, effect: 2591, mount: aim, offset: [0, 90, 0], scale: 0.62 },
      {
        at: 360,
        for: 120,
        effect: 2593,
        mount: { on: "actor", bone: 15 },
        offset: [0, 0, 25],
        follows: "matrix",
        fades: true,
      },
      { at: 465, for: 180, effect: 2594, mount: aim, offset: [0, 90, 0], scale: 0.9, fades: true },
    ],
    hits: [
      ...every(105, 270, 15, { weight: 1, effect: 1, scale: 0.3 }).map((hit, index) =>
        index % 3 ? { ...hit, effect: undefined } : hit,
      ),
      { at: 465, weight: 12, effect: 2, alone: true },
    ],
    dims: true,
    shots: [
      actor(0),
      foes(100, 1900, { lift: 30 }),
      foes(232, 1500, { side: -44, pitch: 11, lift: 35 }),
      actor(358, -36),
      foes(452, 1900, { pitch: 18, lift: 40 }),
    ],
  },
  "ramza-attack": {
    record: 30,
    updates: 116,
    rush: 413,
    effects: [{ at: 23, for: 60, effect: 35, mount: root, offset: [0, 50, 80], angles: [55, 0, 165] }],
    hits: [{ at: 24, weight: 1, ...slash }],
    close: 0.62,
  },
  shout: {
    record: 53,
    updates: 121,
    effects: [{ at: 43, for: 60, effect: 545, mount: body, offset: [0, 100, 80], scale: 0.6 }],
    hits: [{ at: 87, weight: 1, effect: gains }],
    dims: true,
    shots: [actor(0, 26), actor(40, -20, { distance: 680, lift: 10, nears: 0.002 })],
  },
  galvanize: {
    record: 50,
    updates: 126,
    effects: [
      { at: 1, for: 20, effect: 90, mount: hand, follows: "translation", fades: true },
      { at: 43, for: 60, effect: 545, mount: body, offset: [0, 100, 50], scale: 0.6 },
    ],
    hits: [{ at: 87, weight: 1, effect: gains }],
    dims: true,
    shots: [actor(0), foes(76, 1700, { side: 180, pitch: 18 })],
  },
  enervate: {
    record: 51,
    updates: 236,
    rush: 419,
    effects: [
      { at: 47, for: 120, effect: 1363, mount: struck(1), offset: [0, 50, 0], scale: 0.65 },
      { at: 49, for: 120, effect: 1360, mount: root, offset: [0, 20, 0], angles: [0, 0, 145], follows: "matrix" },
      { at: 81, for: 120, effect: 1364, mount: struck(1), offset: [0, 50, 0], scale: 0.65 },
      { at: 84, for: 120, effect: 1361, mount: root, offset: [0, 140, -20], angles: [0, 0, 225], follows: "matrix" },
      { at: 119, for: 120, effect: 1362, mount: root, offset: [-30, 100, 0], follows: "matrix" },
      { at: 123, for: 120, effect: 1365, mount: struck(1), offset: [0, 50, 0], scale: 0.65 },
    ],
    hits: [
      { at: 49, weight: 1, ...slash },
      { at: 82, weight: 1, ...slash },
      { at: 121, weight: 3, effect: 2, scale: 0.7 },
    ],
    dims: true,
    shots: [actor(0), foes(38, 1200, { side: 62, pitch: 11 }), foes(100, 1300, { side: -58, pitch: 9, lift: 25 })],
  },
  "goblin-attack": {
    record: 30,
    updates: 80,
    rush: 451,
    effects: [],
    hits: [{ at: 20, weight: 1, ...slash }],
    close: 0.7,
  },
  strike: {
    record: 40,
    updates: 105,
    rush: 469,
    effects: [],
    hits: [{ at: 40, weight: 1, effect: 2, scale: 0.6 }],
    shots: [actor(0), foes(24, 1300)],
  },
  laceration: {
    record: 30,
    updates: 80,
    rush: 339,
    effects: [{ at: 19, for: 60, effect: 35, mount: root, offset: [0, 60, 0], angles: [0, 0, 90] }],
    hits: [{ at: 22, weight: 1, ...slash }],
    close: 0.7,
  },
  "blood-sword": {
    record: 40,
    updates: 130,
    rush: 397,
    effects: [{ at: 36, for: 60, effect: 35, mount: root, offset: [0, 120, 50] }],
    hits: [{ at: 40, weight: 1, effect: 2, scale: 0.6 }],
    shots: [actor(0), foes(26, 1400)],
  },
  brace: {
    record: 51,
    updates: 84,
    holds: 114,
    effects: [],
    hits: [{ at: 22, weight: 1, effect: gains }],
    shots: [actor(0)],
  },
  "giant-attack": {
    record: 30,
    updates: 140,
    effects: [],
    hits: [{ at: 30, weight: 1, effect: 2, scale: 0.7 }],
    close: 0.75,
  },
  swing: {
    record: 40,
    updates: 200,
    rush: 500,
    effects: [{ at: 65, for: 120, effect: 38, mount: struck(0), scale: 1.2 }],
    hits: [{ at: 65, weight: 1, effect: 2, scale: 0.8 }],
    shots: [actor(0), foes(40, 1900, { pitch: 17 })],
  },
  haste: {
    record: 52,
    updates: 160,
    effects: [{ at: 5, for: 60, effect: 40, mount: hand, scale: 2 }],
    hits: [{ at: 41, weight: 1, effect: gains, scale: 1.8 }],
    shots: [actor(0)],
  },
  flurry: {
    record: 53,
    updates: 280,
    dims: true,
    effects: [
      { at: 72, for: 60, effect: 422, mount: root, offset: [0, -5, 50], angles: [0, 0, 85], scale: 2.5 },
      { at: 96, for: 60, effect: 422, mount: root, offset: [0, -5, 50], angles: [0, 0, 275], scale: 2.5 },
      { at: 121, for: 60, effect: 422, mount: root, offset: [0, -5, 50], angles: [0, 0, 85], scale: 2.5 },
      { at: 164, for: 60, effect: 421, mount: root, offset: [0, -5, 50], angles: [0, 0, 275], scale: 2.5 },
    ],
    hits: [
      ...[73, 93, 123].map((at) => ({ at, weight: 1, ...slash })),
      ...[165, 167, 169].map((at) => ({ at, weight: 2, effect: 2, scale: 0.6 })),
    ],
    shots: [actor(0), foes(62, 1900), foes(140, 1700, { side: -40, pitch: 12 })],
  },
  "attack-up": {
    record: 54,
    updates: 118,
    effects: [{ at: 40, for: 60, effect: 1775, mount: body, scale: 0.7, fades: true }],
    hits: [{ at: 71, weight: 1, effect: gains }],
    shots: [actor(0)],
  },
  icebrand: {
    record: 55,
    updates: 482,
    effects: [
      { at: 25, for: 120, effect: 3280, mount: sword, follows: "matrix" },
      { at: 50, for: 96, effect: 3288, mount: { on: "actor", bone: 14 }, follows: "matrix", fades: true },
      { at: 65, for: 120, effect: 3280, mount: sword, follows: "matrix" },
      { at: 105, for: 120, effect: 3280, mount: sword, follows: "matrix" },
      { at: 150, for: 130, effect: 3282, mount: aim, offset: [0, 0, -30], scale: 0.38 },
      { at: 150, for: 145, effect: 3281, mount: sword, scale: 0.6, follows: "matrix", fades: true },
      { at: 310, for: 90, effect: 3282, mount: aim, scale: 0.5 },
      { at: 323, for: 75, effect: 3283, mount: sword, follows: "matrix", fades: true },
      { at: 335, for: 90, effect: 3284, mount: struck(0) },
      { at: 415, for: 120, effect: 3280, mount: sword, follows: "matrix" },
      { at: 444, for: 120, effect: 3280, mount: sword, follows: "matrix" },
    ],
    hits: [
      ...every(180, 240, 20, { weight: 1, effect: 1, scale: 0.34 }),
      { at: 260, weight: 3, effect: 1, scale: 0.55 },
      ...every(335, 365, 10, { weight: 1, effect: 1, scale: 0.34 }),
      { at: 400, weight: 5, effect: 2, scale: 0.8 },
    ],
    dims: true,
    shots: [
      actor(0),
      actor(84, -26, { distance: 720, lift: 20 }),
      foes(152, 1700),
      actor(284, -34),
      foes(326, 1500, { side: -40, lift: 15 }),
    ],
  },
  ultima: {
    record: 56,
    updates: 640,
    rush: 500,
    stays: true,
    effects: [
      { at: 31, for: 90, effect: 3285, mount: root, offset: [20, 50, -50] },
      { at: 31, for: 90, effect: 3207, mount: root, offset: [20, 0, -50] },
      { at: 33, for: 90, effect: 3286, mount: root, offset: [20, 50, 0], angles: [0, 0, 90] },
      { at: 33, for: 90, effect: 3208, mount: root, offset: [20, 0, 0] },
      { at: 79, for: 90, effect: 3285, mount: root, offset: [0, 160, -100], angles: [0, 0, 90] },
      { at: 81, for: 90, effect: 3286, mount: root, offset: [0, 160, -100] },
      { at: 123, for: 120, effect: 375, mount: sword },
      {
        at: 140,
        for: 350,
        effect: 3288,
        mount: { on: "actor", bone: 14 },
        offset: [-10, 0, 0],
        follows: "matrix",
        fades: true,
      },
      { at: 165, for: 145, effect: 3287, mount: root, offset: [0, 200, 0], follows: "matrix", fades: true },
      {
        at: 340,
        for: 150,
        effect: 3288,
        mount: { on: "actor", bone: 7 },
        offset: [10, 0, 0],
        follows: "matrix",
        fades: true,
      },
      { at: 345, for: 150, effect: 3289, mount: aim, angles: [0, 90, 0], scale: 0.7, fades: true },
      { at: 490, for: 150, effect: 3290, mount: aim, angles: [0, 90, 0], scale: 0.7, fades: true },
    ],
    hits: [
      ...[45, 51, 90, 96].map((at) => ({ at, weight: 1, ...slash, scale: 0.35 })),
      ...every(495, 535, 10, { weight: 1 }),
      { at: 545, weight: 10, effect: 2 },
    ],
    dims: true,
    shots: [
      actor(0),
      foes(38, 1700, { side: 60 }),
      actor(112, 24, { distance: 1100, lift: 20 }),
      actor(228, -30, { distance: 680, lift: 30 }),
      foes(345, 1900, { pitch: 18, lift: 60 }),
      actor(410, 30, { distance: 850 }),
      foes(484, 2100, { side: -34, pitch: 18, lift: 40 }),
    ],
  },
  "agrias-attack": {
    record: 30,
    updates: 126,
    rush: 500,
    effects: [{ at: 27, for: 60, effect: 35, mount: root, offset: [0, 60, 40], angles: [60, 0, 135] }],
    hits: [{ at: 32, weight: 1, ...slash }],
    close: 0.62,
  },
  pride: {
    record: 50,
    updates: 126,
    effects: [{ at: 48, for: 120, effect: 1366, mount: sword, offset: [10, 0, 88], follows: "translation" }],
    hits: [{ at: 78, weight: 1, effect: gains }],
    dims: true,
    shots: [actor(0, 30, { lift: 25 }), foes(72, 1700, { side: 180, pitch: 18 })],
  },
  judgment: {
    record: 51,
    updates: 206,
    // Its own effect, 1367, has an operation the engine does not read yet: Hallowed Bolt's crystals stand in for it.
    effects: [
      { at: 88, for: 60, effect: 1366, mount: sword, offset: [10, 0, 88], follows: "translation" },
      { at: 124, for: 200, effect: 1370, mount: struck(0), scale: 0.42 },
    ],
    hits: [{ at: 133, weight: 1, effect: 2, scale: 0.7 }],
    dims: true,
    shots: [actor(0), actor(76, -30, { distance: 760, lift: 15 }), foes(112, 1400, { lift: 25 })],
  },
  hallowed: {
    record: 53,
    updates: 300,
    lead: 42,
    effects: [
      { at: 98, for: 200, effect: 1369, mount: aim, scale: 0.8 },
      { at: 198, for: 200, effect: 1370, mount: aim, scale: 0.8 },
    ],
    hits: [
      ...[105, 130, 145, 160].map((at) => ({ at, weight: 1, effect: 1, scale: 0.5 })),
      { at: 207, weight: 4, effect: 2, scale: 0.8 },
    ],
    dims: true,
    shots: [actor(0, 36, { lift: 15 }), foes(94, 1700, { lift: 30 }), foes(190, 1900, { side: -30, lift: 40 })],
  },
  sure: {
    record: 54,
    updates: 118,
    effects: [{ at: 45, for: 60, effect: 1775, mount: body, scale: 0.7, fades: true }],
    hits: [{ at: 61, weight: 1, effect: gains }],
    shots: [actor(0, -30)],
  },
  ruination: {
    record: 55,
    updates: 340,
    effects: [
      ...row(20, 15, 4047, (index) => 155 + index * 15),
      { at: 43, for: 120, effect: 4031, mount: root, offset: [0, 90, 0], angles: [0, 0, -90] },
      { at: 115, for: 120, effect: 2744, mount: { on: "actor", bone: 18 }, offset: [0, -50, 0], scale: 0.4 },
      { at: 119, for: 120, effect: 4031, mount: root, offset: [0, -20, 0] },
      ...row(150, 30, 4048, () => 180),
    ],
    hits: [
      ...[185, 190, 195, 245, 250, 255].map((at) => ({ at, weight: 1, effect: 1, scale: 0.5 })),
      ...[275, 280, 285].map((at) => ({ at, weight: 1 })),
      { at: 310, weight: 9, effect: 2 },
    ],
    dims: true,
    shots: [
      actor(0),
      foes(62, 1700),
      actor(104, -30, { distance: 900 }),
      foes(148, 1900, { side: -36, lift: 30 }),
      foes(238, 2200, { side: 40, pitch: 20, lift: 30 }),
    ],
  },
};

/** The original's own mark under the feet of whoever's turn it is. */
// Those that later battles add are shown as ones the same body already has.
shows.miasma = shows["blood-sword"];
shows.blast = { ...shows["goblin-attack"], stays: true };

export const turnRing = 41;
/** What the fallen go up in, a small one and a large one, and how long after their fall. */
export const smokes = { 1: 42, 2: 205 } as const;
export const smokesAfter = 17;

/** The banks the effects are read from. */
export const effectBanks: Record<string, number[]> = {
  "_EffCommon2_0.bin.dz": [1, 2, 5, 6, 9, 16, 17, 35, 38, 40, 41, 42, 54, 90, 107],
  "_EffCommon2_1.bin.dz": [205, 254, 350, 375, 421, 422],
  "_EffCommon2_5.bin.dz": [1775, 2744],
  "_EffChr081.bin.dz": [293, 294, 2491, 2587, 2588, 2589, 2590, 2591, 2593, 2594],
  "_EffChr114.bin.dz": [
    545, 1360, 1361, 1362, 1363, 1364, 1365, 3207, 3208, 3280, 3281, 3282, 3283, 3284, 3285, 3286, 3287, 3288, 3289,
    3290,
  ],
  "_EffChr400.bin.dz": [1366, 1369, 1370, 4031, 4047, 4048],
};
/** Those that draw models kept in their own bank. */
export const modelled: readonly number[] = [4031, 4048];
/** The update by which an effect has shown all it is drawn with. */
export const sampleThrough = (effect: number) => ({ 41: 60, 107: 40, 2590: 45, 3290: 62 })[effect] ?? 24;
/** Where the models that effects hold are listed, and their files. */
export const effectSockets = {
  tables: ["EffFix_friend_support.bin.dz", "EffFix_friend_support_WW.bin.dz"] as const,
  files: (variant: number) => {
    const id = String(variant).padStart(4, "0");
    return { model: `EM_${id}.g1m.dz`, texture: `ET_${id}.g1t.dz` };
  },
};
