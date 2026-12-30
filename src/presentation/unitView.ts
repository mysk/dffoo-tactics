import {
  boneJoint,
  characterRecordLimit,
  g2aInspect,
  g2aInspectRecord,
  packSkinningPaletteFromHierarchy,
  prepareCharacterPose,
  type G2aClip,
  type G2aMotionRecord,
  type SceneCharacter,
  type SceneRenderer,
} from "@memoriaengine/formats/g1m";
import type { Vec3 } from "@memoriaengine/runtime";
import type { EntityHandle } from "@memoriaengine/runtime/scripts";
import { climb } from "../tactics/movement.ts";
import { footing, sideHeight, toward, type Direction, type FieldMap, type Tile } from "../tactics/map.ts";
import { smokesAfter } from "./actions.ts";
import { facingYaw, placeCentre, worldHeight } from "./space.ts";

/** The motion record every character stands in. */
const standingRecord = 0;
/** How a character goes on foot: a motion record, how fast it plays, and the part of it that is repeated. */
type Gait = {
  record: number;
  rate: number;
  part?: [from: number, to: number];
  /** The joints that go on standing while the others walk, the waist first. */
  still?: readonly number[];
};
/**
 * Characters of the party keep a run on the spot at 133. An enemy has no such motion: hit hard it is driven back and
 * walks up again (81), and a part of those steps, a goblin's and a skeleton's in reverse, is its walk. It reels as it
 * does so, and that is left out: from the waist up it keeps its stance.
 */
export const gaits = {
  run: { record: 133, rate: 1.1 },
  patter: { record: 133, rate: 1.7 },
  goblin: { record: 81, rate: -2.2, part: [4, 64], still: [3, 4, 5, 6, 7, 11, 12, 13] },
  skeleton: { record: 81, rate: -2.2, part: [8, 70], still: [3, 4, 5, 6, 7, 12, 13, 14, 15, 19] },
  giant: { record: 81, rate: 1.2, part: [50, 98], still: [3, 4, 5, 6, 7, 8, 12, 13, 14, 15] },
} satisfies Record<string, Gait>;
export type GaitName = keyof typeof gaits;
/** What it does as it is hit, lightly or hard. */
const reactions = { light: 80, hard: 87 } as const;
/** How the party falls, and lies there. */
const falls = { fall: 82, lies: 83 } as const;
/** An enemy reels, and is gone in a cloud of smoke. */
const reels = 86;
/** The bone the staff is held by, and how far along it from there its head is. */
const grip = 15;
const staffLength = 58;
/** The updates one that has fallen lies there, and those it takes to go. */
const liesFor = 50;
const goesIn = 45;
const pelvis = 2;
/** The joint a motion carries across the ground. */
const root = 1;
const blendUpdates = 8;
/** The updates a tile takes on foot, and a leap up or down. */
const walkUpdates = 25;
/** One that is twice as wide takes longer strides, more slowly. */
const heavy = 1.6;
const leapUpdates = 32;
/** The updates from one foot coming down to the next. */
const footfall = 9;
/** A rise a unit takes in its stride, in h. Anything more it leaps. */
const stride = 1;

type Motion = {
  record: G2aMotionRecord;
  clip: G2aClip;
  /** The clocks it is repeated between. */
  part: readonly [from: number, to: number];
  /** How far the motion itself carries the body from where it stands, at each clock. It is taken off again. */
  carried?: Vec3[];
  /** For one that rushes at its target: how far ahead of where it stands it is, at each clock. */
  rush?: number[];
  advance?: number;
};
/** A motion to act with. `rush` is how far it goes to its target as it was made. */
export type Act = { record: number; rush?: number };
/** One that is played once goes on to another record as it ends. */
type Playing = Motion & { clock: number; rate: number; then?: number };

/** Plays a character's motions over one another, so a walk settles into standing and does not snap to it. */
class Motions {
  #now?: Playing;
  #before?: Playing;
  #blend = 0;
  #count = 0;
  /** The clock of standing, which runs on through a walk that leaves some joints to it. */
  #breath = 0;

  private constructor(
    private readonly held: { stand: Motion; go: Motion; acts: Map<number, Motion> },
    /** How high the figure is as it stands. */
    readonly tall: number,
  ) {}

  static async of(actor: SceneCharacter, gait: Gait, records: readonly Act[]): Promise<Motions> {
    const { asset } = actor.instance!.unit;
    const sample = await prepareCharacterPose();
    const motion = async (index: number, part?: [number, number], ground?: number): Promise<Motion> => {
      const read = await g2aInspectRecord(asset.mot, index);
      if (read.status === "unsupported") throw new Error(`Motion ${index}: ${read.reason}`);
      const { record } = read;
      const inspected = await g2aInspect(asset.mot, record.clipKey);
      if (inspected.status === "unsupported") throw new Error(`Motion ${index}: ${inspected.reason}`);
      const { clip } = inspected;
      const limit = characterRecordLimit(record, clip);
      const whole: Motion = { record, clip, part: part ?? [record.restartClock, limit] };
      if (ground === undefined) return whole;
      const poses = Array.from({ length: Math.max(1, Math.floor(limit)) }, (_, clock) => worldAt(whole, clock));
      // A small character may share the motion of a tall one, and would run in the air.
      const over = Math.min(...poses.slice(...whole.part).map(lowest)) - ground;
      return {
        ...whole,
        carried: poses.map((world) => (part ? [world[pelvis][12], over, world[pelvis][14]] : [0, over, 0])),
      };
    };
    const worldAt = ({ record, clip }: Motion, clock: number) => {
      const posed = sample(asset, clock, record.clipKey, clip, undefined, undefined, false);
      if (posed.status === "unsupported") throw new Error(`Motion ${record.recordIndex}: ${posed.reason}`);
      return posed.frame.world;
    };
    // The joints from the pelvis on: those before it are the character's root.
    const lowest = (world: ReturnType<typeof worldAt>) => Math.min(...world.slice(pelvis).map((joint) => joint[13]));
    const stand = await motion(standingRecord);
    const go = await motion(gait.record, gait.part, lowest(worldAt(stand, stand.part[0])));
    const acts = await Promise.all(
      records.map(async ({ record, rush }) => {
        const act = await motion(record);
        if (rush === undefined) return [record, act] as const;
        const clocks = Array.from({ length: Math.max(1, Math.floor(act.part[1])) }, (_, clock) => clock);
        return [
          record,
          { ...act, rush: clocks.map((clock) => worldAt(act, clock)[root][14] / rush), advance: rush },
        ] as const;
      }),
    );
    const world = worldAt(stand, stand.part[0]);
    const tall = Math.max(...world.slice(pelvis).map((joint) => joint[13])) - lowest(world);
    const made = new Motions({ stand, go, acts: new Map(acts) }, tall);
    made.stand();
    actor.pose = () => {
      const { from, to, weight, count, breath } = made.#state();
      const [after, before] = [carriedAt(to), carriedAt(from ?? to)];
      const back = after.map((value, axis) => -mix(before[axis], value, weight)) as Vec3;
      return {
        clock: `${count}`,
        sample: async (given) => {
          const root = shifted(given, back);
          const posed = from
            ? sample(asset, from.clock, from.record.clipKey, from.clip, root, {
                clipKey: to.record.clipKey,
                clip: to.clip,
                clock: to.clock,
                weight,
              })
            : sample(asset, to.clock, to.record.clipKey, to.clip, root);
          const goes = to.record === go.record || (to.record === stand.record && from?.record === go.record);
          if (!gait.still || posed.status === "unsupported" || !goes) return posed;
          const stood = sample(asset, breath, stand.record.clipKey, stand.clip, root, undefined, false);
          if (stood.status === "unsupported") return stood;
          // Held as it stands, and carried to where the walk has its waist.
          const waist = gait.still[0];
          const [walks, stands] = [posed.frame.world, stood.frame.world];
          const world = walks.map((joint, index) => {
            if (!gait.still!.includes(index)) return joint;
            const held = Array.from(stands[index]);
            for (const axis of [12, 13, 14]) held[axis] += walks[waist][axis] - stands[waist][axis];
            return held;
          });
          const palettes = asset.groups.map(({ index, skinning }) => ({
            index,
            rows: packSkinningPaletteFromHierarchy(world, skinning),
          }));
          return { ...posed, frame: { ...posed.frame, world, palettes } };
        },
      };
    };
    return made;
  }

  stand() {
    this.#play(this.held.stand, 1);
  }
  go(rate: number) {
    this.#play(this.held.go, rate);
  }

  /** Plays a record once, and then stands or goes on to another. */
  act(record: number, then: number = standingRecord, [far, up]: readonly [number, number] = [0, 0]) {
    const motion = this.held.acts.get(record);
    if (!motion) return;
    // A rush is made to end where its target is and not as far as it was made to go.
    const { rush, advance = 1 } = motion;
    const carried = rush?.map((share): Vec3 => [0, -share * up, share * (advance - far)]);
    this.#start({ ...motion, carried, clock: motion.part[0], rate: 1, then });
  }
  /** The record it plays, and how far into it it is. */
  get playing() {
    return { record: this.#now!.record.recordIndex, clock: this.#now!.clock };
  }
  #next(record: number) {
    const motion = this.held.acts.get(record);
    if (motion) this.#start({ ...motion, clock: motion.part[0], rate: 1 });
    else this.stand();
  }

  #play(motion: Motion, rate: number) {
    if (this.#now?.record === motion.record) this.#now.rate = rate;
    else if (motion === this.held.stand) this.#start({ ...motion, clock: this.#breath, rate });
    else this.#start({ ...motion, clock: motion.part[rate < 0 ? 1 : 0], rate });
  }
  #start(playing: Playing) {
    this.#before = this.#now;
    this.#now = playing;
    this.#blend = this.#before ? blendUpdates : 0;
  }

  advance() {
    this.#count++;
    const [first, last] = this.held.stand.part;
    if (++this.#breath >= last) this.#breath = first;
    if (this.#blend > 0 && --this.#blend === 0) this.#before = undefined;
    for (const playing of [this.#before, this.#now]) {
      if (!playing) continue;
      const [from, to] = playing.part;
      const span = to - from;
      const clock = playing.clock + playing.rate;
      if (playing.then !== undefined) {
        playing.clock = Math.min(clock, to - 0.01);
        if (clock >= to && playing === this.#now) this.#next(playing.then);
        continue;
      }
      const round = clock >= to ? clock - span : clock < from ? clock + span : clock;
      // The ends of a part cut out of a motion do not quite meet: it goes round into itself by a blend.
      const cut = playing.carried && from > playing.record.restartClock;
      if (cut && playing === this.#before) playing.clock = Math.max(0, Math.min(playing.carried!.length - 1, clock));
      else if (cut && round !== clock) this.#start({ ...playing, clock: round });
      else playing.clock = round;
    }
  }

  #state() {
    // Copies: a pose is sampled a moment after it is asked for.
    const [from, to] = [this.#before && { ...this.#before }, { ...this.#now! }];
    return { from, to, weight: 1 - this.#blend / blendUpdates, count: this.#count, breath: this.#breath };
  }
}

type Leg = { from: Vec3; to: Vec3; edge: [number, number]; leap: boolean; updates: number };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function carriedAt({ carried, clock }: Playing): Vec3 {
  if (!carried) return [0, 0, 0];
  const before = Math.min(Math.floor(clock), carried.length - 1);
  const [a, b] = [carried[before], carried[Math.min(before + 1, carried.length - 1)]];
  return a.map((value, axis) => mix(value, b[axis], Math.min(1, clock - before))) as Vec3;
}

/** A root matrix moved by an amount in its own space. */
function shifted(root: ArrayLike<number> | undefined, [x, y, z]: Vec3) {
  if (!x && !y && !z) return root;
  const moved = root ? Array.from(root) : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const axis of [0, 1, 2]) moved[12 + axis] += moved[axis] * x + moved[4 + axis] * y + moved[8 + axis] * z;
  return moved;
}

/** A unit as it is seen: where it stands, which way it is turned and what it is doing. */
export class UnitView {
  position: Vec3 = [0, 0, 0];
  #yaw = 0;
  #turnTo = 0;
  readonly #gait: Gait;
  #motions?: Motions;
  #legs: Leg[] = [];
  #step = 0;
  #arrived?: () => void;
  #actor?: SceneCharacter;
  /** The updates since it fell. */
  #fallen?: number;
  /** Called as a foot comes down, and as a leap lands. */
  onStep?: (at: Vec3, landing: boolean) => void;
  /** Called as an enemy that has fallen goes, for the smoke it goes in. */
  onGone?: () => void;

  constructor(
    private readonly entity: EntityHandle,
    private readonly map: FieldMap,
    gait: GaitName,
    /** How many tiles wide it is. */
    readonly size: number,
    private readonly foe: boolean,
  ) {
    this.#gait = gaits[gait];
  }

  /** Loads its motions, with those of the records it acts with. */
  async ready(scene: SceneRenderer, acts: readonly Act[] = []) {
    const actor = scene.actors.get(this.entity.id);
    await actor?.initialization;
    if (!actor?.instance) throw new Error(`${this.entity.name} did not load: ${actor?.error ?? "no such character"}`);
    this.#motions = await Motions.of(actor, this.#gait, [
      ...[...Object.values(reactions), ...(this.foe ? [reels] : Object.values(falls))].map((record) => ({ record })),
      ...acts,
    ]);
    this.#actor = actor;
  }

  /** Where a bone of the figure is in the world, as it was last drawn. */
  bone(id: number): readonly number[] | undefined {
    const instance = this.#actor?.instance;
    const joint = instance && boneJoint(instance.unit.asset.skeleton.boneIds, id);
    return typeof joint === "number" ? instance?.sampled?.frame.world[joint] : undefined;
  }
  /** Where the head of the staff it holds is. */
  staffHead(): readonly number[] | undefined {
    const held = this.bone(grip);
    return held?.map((value, lane) => (lane >= 12 && lane < 15 ? value + held[lane - 4] * staffLength : value));
  }

  /** Where blows land on it: a bone of its body, or the middle of it where it has no such bone. */
  body(id: number): readonly number[] {
    const [x, y, z] = this.position;
    return this.bone(id) ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y + this.height * 0.55, z, 1];
  }

  /** How high its head is over its feet as it stands. */
  get height(): number {
    return (this.#motions?.tall ?? 90) * this.entity.scale.x;
  }

  /** Plays a motion once, and then stands or goes on to another. One that rushes goes so far ahead, and so far up. */
  perform(record: number, rush?: readonly [far: number, up: number], then?: number) {
    // The motion goes as far as it does in the figure's own measure.
    const { x: scale } = this.entity.scale;
    this.#motions?.act(record, then, rush && [rush[0] / scale, rush[1] / scale]);
  }
  /** Stands, out of a motion it was held in. */
  rest() {
    this.#motions?.stand();
  }
  /** Flinches. Blows that come fast on one another do not each start it again. */
  flinch(hard: boolean) {
    const { record, clock } = this.#motions!.playing;
    const [now, other] = hard ? [reactions.hard, reactions.light] : [reactions.light, reactions.hard];
    if (record === other && !hard && clock < 20) return;
    if (record !== now || clock > 12) this.#motions!.act(now);
  }
  /** Falls. One of the party lies there a while, and an enemy goes up in smoke. */
  fall() {
    this.#fallen = 0;
    if (this.foe) this.#motions?.act(reels);
    else this.#motions?.act(falls.fall, falls.lies);
  }
  /** Stands again, as at the start. */
  rise() {
    this.#fallen = undefined;
    if (this.#actor) this.#actor.opacity = 1;
    this.#motions?.stand();
  }
  get gone() {
    return this.#fallen !== undefined;
  }

  get walking() {
    return this.#legs.length > 0;
  }

  place(tile: Tile, facing: Direction) {
    this.position = placeCentre(this.map, { ...tile, size: this.size });
    this.#yaw = this.#turnTo = facingYaw(facing);
    this.#write();
  }

  face(facing: Direction) {
    this.#turnTo = facingYaw(facing);
  }

  /** Turns to a point of the world. */
  lookAt([x, , z]: Vec3) {
    this.#turnTo = (Math.atan2(x - this.position[0], z - this.position[2]) * 180) / Math.PI;
  }

  /** Goes along a path of tiles, the first of them the one it stands on. Settles as it arrives. */
  walk(path: readonly Tile[]): Promise<void> {
    const { size } = this;
    this.#legs = path.slice(1).map((tile, index) => {
      const before = path[index];
      const [low, high] = [before, tile].map((at) => footing(this.map, { ...at, size }) ?? 0);
      // One that stands on several tiles goes from the top of those to the top of the next.
      const leaves = size > 1 ? low : sideHeight(before, toward(before, tile));
      const rise = size > 1 ? high - low : climb(before, tile);
      const leap = Math.abs(rise) > stride * size;
      const updates = leap ? leapUpdates + Math.abs(rise) * 2 : walkUpdates + Math.abs(high - low) * 3;
      return {
        from: placeCentre(this.map, { ...before, size }),
        to: placeCentre(this.map, { ...tile, size }),
        edge: [worldHeight(leaves), worldHeight(leaves + rise)],
        leap,
        updates: Math.round(updates * (size > 1 ? heavy : 1)),
      };
    });
    this.#step = 0;
    if (!this.#legs.length) return Promise.resolve();
    return new Promise((resolve) => (this.#arrived = resolve));
  }

  update() {
    this.#motions?.advance();
    if (this.#fallen !== undefined && this.#actor) {
      this.#fallen++;
      if (!this.foe) this.#actor.opacity = Math.max(0, Math.min(1, 1 - (this.#fallen - 60 - liesFor) / goesIn));
      else if (this.#fallen === smokesAfter) {
        this.#actor.opacity = 0;
        this.onGone?.();
      }
    }
    const leg = this.#legs[0];
    if (leg) {
      // In the air the feet all but stop.
      this.#motions?.go(this.#gait.rate * (leg.leap ? 0.3 : 1));
      this.#step++;
      const t = Math.min(1, this.#step / leg.updates);
      this.#turnTo = (Math.atan2(leg.to[0] - leg.from[0], leg.to[2] - leg.from[2]) * 180) / Math.PI;
      this.position = leg.leap ? leapAt(leg, t) : strideAt(leg, t);
      if (leg.leap ? this.#step === Math.round(leg.updates * 0.84) : this.#step % footfall === 1)
        this.onStep?.(this.position, leg.leap);
      if (t === 1) {
        this.#legs.shift();
        this.#step = 0;
        if (!this.#legs.length) {
          this.#motions?.stand();
          this.#arrived?.();
        }
      }
    }
    const left = ((((this.#turnTo - this.#yaw) % 360) + 540) % 360) - 180;
    this.#yaw += Math.sign(left) * Math.min(Math.abs(left), Math.max(4, Math.abs(left) * 0.24));
    this.#write();
  }

  #write() {
    const [x, y, z] = this.position;
    this.entity.position.set(x, y, z);
    this.entity.rotation.set(0, this.#yaw, 0);
  }
}

/** On foot: along each tile's own slope, with a small rise taken as the edge is crossed. */
function strideAt({ from, to, edge: [leaves, lands] }: Leg, t: number): Vec3 {
  const crossing = Math.max(0, Math.min(1, (t - 0.4) / 0.2));
  const near = mix(from[1], leaves, Math.min(1, t * 2));
  const far = mix(lands, to[1], Math.max(0, t * 2 - 1));
  return [mix(from[0], to[0], t), mix(near, far, crossing * crossing * (3 - 2 * crossing)), mix(from[2], to[2], t)];
}

/** A leap: gathers, flies in an arc that clears the higher edge, and lands. */
function leapAt({ from, to, edge }: Leg, t: number): Vec3 {
  const air = Math.max(0, Math.min(1, (t - 0.16) / 0.68));
  const top = Math.max(from[1], to[1], ...edge) + 34;
  // The arc through both ends that peaks at the top.
  const [up, down] = [Math.sqrt(top - from[1]), Math.sqrt(top - to[1])];
  const peak = up / (up + down);
  const fall = air < peak ? (1 - air / peak) ** 2 * (top - from[1]) : ((air - peak) / (1 - peak)) ** 2 * (top - to[1]);
  const across = mix(0.08 * Math.min(1, t / 0.16), 1 - 0.08 * Math.min(1, (1 - t) / 0.16), air);
  return [mix(from[0], to[0], across), top - fall, mix(from[2], to[2], across)];
}
