import type { Vec3 } from "@memoriaengine/runtime";
import type { FieldMap } from "../tactics/map.ts";
import { styles } from "./boardShaders.ts";
import { chances } from "./chance.ts";
import { cornerX, cornerZ, groundAt, tileSize } from "./space.ts";

type Colour = readonly [r: number, g: number, b: number, a: number];
type Eyes = { right: Vec3; up: Vec3 };
/** What a foot stirs up: dust from a track, a few blades from grass, drops and a ring from water. */
export type Stir = "dust" | "grass" | "water";
type Bit = {
  from: Vec3;
  speed: Vec3;
  pull: number;
  size: number;
  grow: number;
  life: number;
  born: number;
  colour: Colour;
  style: number;
};

const wrap = (value: number, span: number) => ((value % span) + span) % span;
const wing = [0.93, 0.95, 1, 1] as const;
const butterflies: Colour[] = [
  [1, 0.93, 0.45, 1],
  [0.97, 0.97, 1, 1],
  [1, 0.62, 0.25, 1],
  [0.6, 0.78, 1, 1],
  [1, 0.97, 0.7, 1],
];

/** What flies, floats and falls over the field. All of it but what feet stir up follows from the time alone. */
export class Life {
  readonly #motes: number[][];
  readonly #trees: { x: number; y: number; z: number; wide: number }[];
  readonly #flowers: Vec3[];
  readonly #chance = chances(31);
  #bits: Bit[] = [];

  constructor(private readonly map: FieldMap) {
    const chance = chances(5);
    this.#motes = Array.from({ length: 110 }, () => Array.from({ length: 6 }, chance));
    const placed = map.props.map(({ kind, at: [x, z], offset: [ox, oz] = [0, 0], scale = 1 }) => {
      const at: Vec3 = [cornerX(map, x + 0.5 + ox), 0, cornerZ(map, z + 0.5 + oz)];
      at[1] = groundAt(map, at[0], at[2]);
      return { kind, at, scale };
    });
    this.#trees = placed
      .filter(({ kind, at }) => (kind === "tree" || kind === "oak") && Math.hypot(at[0], at[2]) < 1300)
      .map(({ at: [x, y, z], scale }) => ({ x, y, z, wide: 105 * scale }));
    this.#flowers = placed.filter(({ kind }) => kind === "flowers").map(({ at }) => at);
  }

  stir(kind: Stir, [x, y, z]: Vec3, hard: boolean, now: number) {
    const chance = this.#chance;
    const spread = (by: number) => (chance() - 0.5) * by;
    const many = hard ? 3 : 1;
    const add = (count: number, make: () => Omit<Bit, "born">) => {
      for (let i = 0; i < count * many; i++) this.#bits.push({ ...make(), born: now + chance() * 0.05 });
    };
    if (kind === "water") {
      add(1, () => ripple([x + spread(10), y + 1, z + spread(10)], hard ? 46 : 32));
      add(6, () => ({
        from: [x + spread(14), y + 3, z + spread(14)],
        speed: [spread(130), 110 + chance() * 110, spread(130)],
        pull: 520,
        size: 2.6,
        grow: 0,
        life: 0.5,
        colour: [0.86, 0.96, 1, 0.9],
        style: styles.soft,
      }));
      return;
    }
    const dust = kind === "dust";
    add(dust ? 4 : 1, () => ({
      from: [x + spread(18), y + 5, z + spread(18)],
      speed: [spread(46), 16 + chance() * 20, spread(46)],
      pull: 10,
      size: dust ? 11 : 8,
      grow: dust ? 32 : 22,
      life: 0.7 + chance() * 0.35,
      colour: dust ? [0.82, 0.72, 0.53, 0.42] : [0.78, 0.78, 0.55, 0.2],
      style: styles.soft,
    }));
    if (!dust)
      add(2, () => ({
        from: [x + spread(20), y + 6, z + spread(20)],
        speed: [spread(100), 70 + chance() * 70, spread(100)],
        pull: 260,
        size: 3,
        grow: 0,
        life: 0.6,
        colour: [0.5, 0.68, 0.2, 1],
        style: styles.leaf,
      }));
  }

  /** A ring that spreads where something stands in the water. */
  ring([x, y, z]: Vec3, now: number) {
    this.#bits.push({ ...ripple([x, y + 1, z], 44), born: now });
  }

  /** Keeps the birds away, while the camera is down where they would fly into it. */
  grounded = false;

  /** The birds, which are high enough to throw their shadows over the board. */
  birds(time: number): number[] {
    if (this.grounded) return [];
    const period = 34;
    const [round, t] = [Math.floor(time / period), (time % period) / 13 - 0.25];
    if (t > 1) return [];
    const heading = round * 2.4 + 0.6;
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const out: number[] = [];
    for (let i = 0; i < 6; i++) {
      const rank = Math.ceil(i / 2);
      const [ahead, aside] = [(t * 2 - 1) * 2900 - rank * 62, (i % 2 ? 1 : -1) * rank * 58 + (round % 3) * 160 - 160];
      const y = 560 + Math.sin(time * 0.9 + i) * 14 + i * 5;
      const beat = Math.sin(time * 9 + i * 1.7) * (Math.sin(time * 0.8 + i) > -0.3 ? 1 : 0.15);
      const at = (forward: number, side: number, up: number) => [
        sin * (ahead + forward) + cos * (aside + side),
        y + up,
        cos * (ahead + forward) - sin * (aside + side),
      ];
      const tip = 13 * beat;
      const shape = [
        at(17, 0, 0),
        at(-15, 4, 0),
        at(-15, -4, 0),
        ...[1, -1].flatMap((way) => [
          at(8, 0, 1),
          at(-6, 0, 1),
          at(1, way * 15, 4 + tip * 0.5),
          at(-5, way * 14, 4 + tip * 0.5),
          at(3, way * 13, 4 + tip * 0.5),
          at(-8, way * 31, 2 + tip),
        ]),
      ];
      for (const point of shape) out.push(...point, 0, 0, ...wing, styles.plain);
    }
    return out;
  }

  /** Everything small, as flat pieces turned to the camera. Called with the time once a frame. */
  small(time: number, eyes: Eyes): number[] {
    const out: number[] = [];
    this.#pollen(out, time, eyes);
    this.#leaves(out, time, eyes);
    this.#wings(out, time);
    this.#bits = this.#bits.filter(({ born, life }) => time < born + life);
    for (const bit of this.#bits) {
      const age = time - bit.born;
      if (age < 0) continue;
      const t = age / bit.life;
      const drag = bit.style === styles.soft && bit.grow ? 1 - 0.5 * t : 1;
      const at = bit.from.map((value, axis) => value + bit.speed[axis] * age * drag) as Vec3;
      at[1] -= (bit.pull * age * age) / 2;
      const size = bit.size + bit.grow * Math.sqrt(t);
      const [r, g, b, a] = bit.colour;
      const colour: Colour = [r, g, b, a * (1 - t * t)];
      const level: Eyes = { right: [1, 0, 0], up: [0, 0, 1] };
      piece(
        out,
        at,
        size,
        bit.style === styles.ripple ? level : eyes,
        colour,
        bit.style,
        bit.style === styles.leaf ? age * 9 : 0,
      );
    }
    return out;
  }

  /** Pollen that hangs in the light, carried by the wind. */
  #pollen(out: number[], time: number, eyes: Eyes) {
    const span = 2100;
    for (const [a, b, c, d, e, f] of this.#motes) {
      const x = wrap(a * span + time * (16 + d * 16), span) - span / 2 + Math.sin(time * 0.7 + e * 40) * 14;
      const z = wrap(b * span + time * (7 + e * 6), span) - span / 2 + Math.cos(time * 0.6 + d * 40) * 14;
      const y = groundAt(this.map, x, z) + 16 + c * 190 + Math.sin(time * 0.5 + f * 30) * 12;
      const shine = 0.45 + 0.55 * Math.sin(time * (0.8 + d) + f * 60);
      // It comes and goes at the ends of its way, and does not jump.
      const edge = Math.min(1, (span / 2 - Math.max(Math.abs(x), Math.abs(z))) / 120);
      if (shine <= 0 || edge <= 0) continue;
      piece(out, [x, y, z], 2.6 + f * 2.6, eyes, [1, 0.97, 0.78, shine * edge * 0.85], styles.soft);
    }
  }

  /** Leaves let go of the trees now and then, and rock down to the ground. */
  #leaves(out: number[], time: number, eyes: Eyes) {
    this.#trees.forEach(({ x, y, z, wide }, tree) => {
      for (let i = 0; i < 4; i++) {
        const period = 9 + i * 1.7;
        const clock = time + tree * 3.1 + i * 2.6;
        const t = (clock % period) / 7;
        if (t > 1.15) continue;
        const pick = chances(tree * 97 + i * 13 + Math.floor(clock / period) * 7);
        const [angle, off] = [pick() * 6.3, pick() * wide];
        const height = wide * (1.1 + pick() * 0.8);
        const fallen = Math.min(1, t);
        const at: Vec3 = [
          x + Math.cos(angle) * off + fallen * 130 + Math.sin(clock * 2.1) * 12 * (1 - fallen),
          y + height * (1 - fallen),
          z + Math.sin(angle) * off + fallen * 50 + Math.cos(clock * 1.7) * 12 * (1 - fallen),
        ];
        at[1] = Math.max(at[1], groundAt(this.map, at[0], at[2]) + 2);
        const fade = Math.min(1, t * 8, (1.15 - t) * 6);
        const tone = pick();
        piece(out, at, 5, eyes, [0.5 + tone * 0.45, 0.62, 0.2, fade], styles.leaf, clock * 2.6);
      }
    });
  }

  /** Butterflies wander about the flowers. */
  #wings(out: number[], time: number) {
    butterflies.forEach((colour, i) => {
      const home = this.#flowers[(i * 3 + 1) % Math.max(1, this.#flowers.length)];
      if (!home) return;
      const clock = time * 0.55 + i * 11;
      const place = (t: number) => [
        home[0] + Math.sin(t * 0.9) * 85 + Math.sin(t * 2.3 + i) * 34,
        home[2] + Math.cos(t * 0.7 + i) * 80 + Math.sin(t * 2.9) * 26,
      ];
      const [x, z] = place(clock);
      const [nextX, nextZ] = place(clock + 0.05);
      const y = groundAt(this.map, x, z) + 34 + Math.sin(clock * 3.1) * 13 + Math.sin(time * 9 + i) * 3;
      const heading = Math.atan2(nextX - x, nextZ - z);
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const flap = 0.25 + Math.abs(Math.sin(time * 8.5 + i * 2)) * 1.15;
      for (const way of [1, -1]) {
        const point = (forward: number, reach: number) => {
          const side = reach * Math.cos(flap) * way;
          return [x + sin * forward + cos * side, y + reach * Math.sin(flap), z + cos * forward - sin * side];
        };
        const [body, tail, front, back] = [point(3, 0), point(-3, 0), point(7, 10), point(-6, 9)];
        const [r, g, b, a] = colour;
        for (const [corner, tone] of [
          [body, 0.5],
          [front, 1],
          [back, 0.9],
          [body, 0.5],
          [back, 0.9],
          [tail, 0.45],
        ] as const)
          out.push(...corner, 0, 0, r * tone, g * tone, b * tone, a, styles.plain);
      }
    });
  }
}

const ripple = (from: Vec3, grow: number): Omit<Bit, "born"> => ({
  from,
  speed: [0, 0, 0],
  pull: 0,
  size: 8,
  grow,
  life: 1.3,
  colour: [0.9, 0.98, 1, 0.55],
  style: styles.ripple,
});

export const boardHalf = (map: FieldMap) => (Math.max(map.width, map.depth) / 2) * tileSize;

function piece(out: number[], at: Vec3, size: number, { right, up }: Eyes, colour: Colour, style: number, turn = 0) {
  const [sin, cos] = [Math.sin(turn) * size, Math.cos(turn) * size];
  const corner = (u: number, v: number) => {
    const [across, over] = [u * cos - v * sin, u * sin + v * cos];
    for (const axis of [0, 1, 2]) out.push(at[axis] + right[axis] * across + up[axis] * over);
    out.push((u + 1) / 2, (v + 1) / 2, ...colour, style);
  };
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, -1],
    [1, 1],
    [-1, 1],
  ])
    corner(u, v);
}
