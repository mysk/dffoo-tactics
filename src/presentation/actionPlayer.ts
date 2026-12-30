import { openResource } from "@memoriaengine/formats/content";
import type { SceneRenderer } from "@memoriaengine/formats/g1m";
import {
  composeEffectAttachment,
  loadEffectSocketTable,
  loadIndexedEffect,
  loadStripBank,
} from "@memoriaengine/formats/xf1g";
import type { Vec3 } from "@memoriaengine/runtime";
import {
  chest,
  effectBanks,
  effectSockets,
  flight,
  gains,
  modelled,
  smokes,
  suffers,
  turnRing,
  sampleThrough,
  type ActionShow,
  type Bolt,
  type Mount,
  type ShownEffect,
} from "./actions.ts";
import { loadHeldModels } from "./socketModels.ts";
import { tileSize } from "./space.ts";
import type { UnitView } from "./unitView.ts";

type Matrix = readonly number[];
type Going = { handle: number; shown: ShownEffect; ends: number; whose: UnitView; at: Matrix };
/** An effect of a blow, which stays where it is and is over by itself. */
type Struck = { handle: number; at: Vec3; size: number };
type Flying = { handle: number; from: Vec3; to: Vec3; turn: Matrix; left: number };
type Acting = {
  show: ActionShow;
  actor: UnitView;
  /** Who is struck, the one aimed at first. */
  struck: readonly UnitView[];
  aim: Matrix;
  clock: number;
  onHit: (whom: number, hit: number) => void;
  done: () => void;
};

/** How far short of its target a rush ends. */
const arm = 80;

/** Shows an ability being used: its motion, its effects on their bones, its bolts in flight and its blows landing. */
export class ActionPlayer {
  #acting?: Acting;
  #going: Going[] = [];
  #flying: Flying[] = [];
  #landed: Struck[] = [];
  /** The way the camera stands from what it looks at, in degrees. */
  #camera = 0;
  #marked?: { handle: number; whose: UnitView };
  /** The effects that lie on the ground, which characters are drawn over. */
  readonly rings = new Set<number>();

  constructor(private readonly scene: SceneRenderer) {}

  /** Reads every effect. One that cannot be read is left out, and said. */
  async prepare() {
    const { sceneEffects } = this.scene;
    const read = sceneEffects["host"].read();
    if (!read) throw new Error("There is no content to read the effects from.");
    const socketsOf = await loadEffectSocketTable(read, effectSockets.tables);
    for (const [bank, ids] of Object.entries(effectBanks)) {
      const { bytes } = await read(bank);
      const { sourceSha256: sha256 } = await openResource(bank, bytes);
      // One whose models are not at hand plays without them.
      const held = new Map<number, Awaited<ReturnType<typeof loadHeldModels>>>();
      for (const id of ids) {
        const sockets = socketsOf(id) ?? [];
        if (sockets.length)
          await loadHeldModels(read, sockets).then(
            (models) => held.set(id, models),
            (error) => console.warn(`${bank} gave effect ${id} no models: ${error.message}`),
          );
      }
      const profile = { archive: bank, sha256, slot: 0, mixed: true, sampleThrough };
      const bindings = new Map([...held].map(([id, { bindings }]) => [id, bindings]));
      // The engine plays each effect for 180 updates to learn what it draws with. These show it far sooner, so they
      // are read here and handed to it as if it had read them, which takes a quarter of the time.
      const strips = ids.filter((id) => !modelled.includes(id));
      const part = await loadStripBank(bytes, strips, profile, bindings);
      for (const id of strips)
        sceneEffects["parts"].set(`${bank}/${id}`, Promise.resolve({ part, models: held.get(id) }));
      await this.scene.prepareSceneEffects(bank, strips);
      for (const id of ids)
        if (modelled.includes(id))
          await this.#model(bank, id).catch((error) => console.warn(`${bank} gave no effect ${id}: ${error.message}`));
    }
  }
  /** Reads an effect that draws models of its own bank, which the engine's scene effects do not take by themselves. */
  async #model(bank: string, id: number) {
    const { sceneEffects } = this.scene;
    const [graphs, read] = [sceneEffects["graphs"], sceneEffects["host"].read()];
    if (!graphs || !read) throw new Error("nothing to read it with");
    const resource = await openResource(bank, (await read(bank)).bytes);
    const { effect, meshes, materials, pages } = await loadIndexedEffect(resource, id, [72, 74, 75], undefined, true);
    graphs.stream.publishBindings(pages, { meshes, materials });
    graphs.resources.definitions.set(id, effect);
  }

  /** Acts from one unit to a point of the field. Settles once the motion is over. */
  play(show: ActionShow, actor: UnitView, at: Vec3, struck: readonly UnitView[], onHit: Acting["onHit"]) {
    const [x, , z] = actor.position;
    const yaw = Math.atan2(at[0] - x, at[2] - z);
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const aim = [cos, 0, -sin, 0, 0, 1, 0, 0, sin, 0, cos, 0, ...at, 1];
    const reach = arm + ((actor.size + (struck[0]?.size ?? 1) - 2) * tileSize) / 2;
    const far = Math.max(0, Math.hypot(at[0] - x, at[2] - z) - reach);
    const rush = show.rush && !show.stays ? ([far, at[1] - actor.position[1]] as const) : undefined;
    actor.perform(show.record, rush, show.holds);
    return new Promise<void>((done) => (this.#acting = { show, actor, struck, aim, clock: 0, onHit, done }));
  }

  /** Lights the ground under a unit, or under none. */
  mark(whose?: UnitView) {
    if (whose === this.#marked?.whose) return;
    if (this.#marked) this.scene.stopSceneEffect(this.#marked.handle, "graceful");
    this.#marked = undefined;
    if (!whose) return;
    const handle = this.#start(turnRing, ringAt(whose), true);
    if (handle === null) return;
    this.rings.add(handle);
    this.#marked = { handle, whose };
  }

  /**
   * Turns what is shown to the camera, wherever that has gone. Much of an effect is flat: ETERNA's camera always stands
   * on the same side of it, and from any other it would be seen edge on.
   */
  face(camera: number) {
    this.#camera = camera;
    for (const { handle, shown, whose, at } of this.#going)
      if (facesOf(shown.mount) && !shown.follows) this.#move(handle, this.#faced(at, shown));
      else if (facesOf(shown.mount)) {
        const bone = this.#mount(shown.mount, whose);
        if (bone) this.#move(handle, this.#faced(composed(bone, shown), shown));
      }
    this.#landed = this.#landed.filter(({ handle, at, size }) => {
      if (!this.scene.hasSceneEffect(handle)) return false;
      this.#move(handle, turned(this.#camera, at, size));
      return true;
    });
  }

  /** Something bad comes to a unit, and stays. */
  afflict({ position }: UnitView) {
    this.#land(suffers, position, 1);
  }

  /** The smoke an enemy goes up in. */
  smoke({ position: [x, y, z], size }: UnitView) {
    const up = size > 1 ? 80 : 100;
    this.#land(smokes[size as 1 | 2], [x, y + up, z], 1);
  }

  /** How far into what is being shown it is. */
  get clock() {
    return this.#acting?.clock ?? 0;
  }

  update() {
    for (const handle of this.rings) if (!this.scene.hasSceneEffect(handle)) this.rings.delete(handle);
    if (this.#marked) this.#move(this.#marked.handle, ringAt(this.#marked.whose));
    this.#flying = this.#flying.filter((bolt) => {
      if (--bolt.left <= 0) {
        this.scene.stopSceneEffect(bolt.handle, "forced");
        return false;
      }
      const gone = 1 - bolt.left / flight;
      const at = bolt.from.map((value, axis) => value + (bolt.to[axis] - value) * gone) as Vec3;
      this.#move(bolt.handle, [...bolt.turn.slice(0, 12), ...at, 1]);
      return true;
    });
    this.#going = this.#going.filter((going) => {
      if (!this.scene.hasSceneEffect(going.handle)) return false;
      if (--going.ends <= 0) {
        this.scene.stopSceneEffect(going.handle, going.shown.fades ? "graceful" : "forced");
        return false;
      }
      if (going.shown.follows && !facesOf(going.shown.mount)) {
        const bone = this.#mount(going.shown.mount, going.whose);
        const now = bone && composed(bone, going.shown);
        if (now)
          this.#move(
            going.handle,
            going.shown.follows === "matrix" ? now : [...going.at.slice(0, 12), ...now.slice(12)],
          );
      }
      return true;
    });
    const acting = this.#acting;
    if (!acting) return;
    acting.clock++;
    const { clock, show, actor, struck } = acting;
    for (const shown of show.effects) {
      if (shown.at !== clock) continue;
      const on = shown.mount.on === "struck" ? struck : [actor];
      for (const whose of on) {
        const at = this.#mount(shown.mount, whose);
        if (!at) continue;
        const faces = !!facesOf(shown.mount);
        const placed = composed(at, shown);
        const shownAt = faces ? this.#faced(placed, shown) : placed;
        const handle = this.#start(shown.effect, shownAt, faces || !!shown.follows);
        if (handle !== null) this.#going.push({ handle, shown, ends: shown.for, whose, at: placed });
      }
    }
    for (const bolt of show.bolts ?? []) if (bolt.at === clock) this.#loose(bolt, actor, struck[0]);
    show.hits.forEach((hit, index) => {
      if (hit.at !== clock) return;
      // A run of blows is seen on its targets by turns, and its last on all of them. All at once would be one white blaze.
      const byTurns = show.hits.length >= struck.length * 2 && index < show.hits.length - 1;
      struck.forEach((whom, place) => {
        if (hit.alone && place) return;
        const bone = whom.body(chest);
        if (hit.effect && (!byTurns || index % struck.length === place)) {
          // A buff rises from the feet, and a blow lands on the body.
          const at = hit.effect === gains ? whom.position : (bone.slice(12, 15) as unknown as Vec3);
          const s = (hit.scale ?? 1) * (byTurns ? 0.72 : 1);
          this.#land(hit.effect, at, s);
        }
        acting.onHit(place, index);
      });
    });
    if (clock >= show.updates) {
      this.#acting = undefined;
      if (show.holds) actor.rest();
      acting.done();
    }
  }

  #loose({ effect, mount, offset = [0, 0, 0] }: Bolt, actor: UnitView, target?: UnitView) {
    const from = this.#mount(mount, actor);
    const to = target?.body(chest);
    if (!from || !to) return;
    const start = [0, 1, 2].map(
      (axis) => from[12 + axis] + from[axis] * offset[0] + from[4 + axis] * offset[1] + from[8 + axis] * offset[2],
    ) as Vec3;
    const end: Vec3 = [to[12], to[13], to[14]];
    const turn = facing(start, end);
    const handle = this.#start(effect, [...turn.slice(0, 12), ...start, 1], true);
    if (handle !== null) this.#flying.push({ handle, from: start, to: end, turn, left: flight });
  }

  #mount(mount: Mount, whose: UnitView): Matrix | undefined {
    if (mount.on === "aim") return this.#acting?.aim;
    return mount.on === "staff" ? whose.staffHead() : whose.body(mount.bone);
  }

  /** An effect where it was placed, turned to the camera by as much as it was turned from its mount. */
  #faced(placed: Matrix, { mount, angles, scale }: ShownEffect): Matrix {
    const at: Vec3 = [placed[12], placed[13], placed[14]];
    return composed(turned(this.#camera + facesOf(mount)!.turn, at, 1), { angles, scale });
  }
  /** Shows what a blow or a blessing looks like, over its own time. */
  #land(effect: number, at: Vec3, size: number) {
    const handle = this.#start(effect, turned(this.#camera, at, size), true);
    if (handle !== null) this.#landed.push({ handle, at, size });
  }

  /** Starts an effect that stays put, or one that is moved as it plays. */
  #start(effect: number, at: Matrix, moves: boolean): number | null {
    const attachment = new Float32Array(at);
    if (!moves) return this.scene.playSceneEffect(effect, attachment);
    // The engine's scene effects have no way yet to be moved once they play. The set they are kept in has.
    const { sceneEffects } = this.scene;
    const graphs = sceneEffects["graphs"];
    const definition = graphs?.resources.definitions.get(effect);
    if (!graphs || !definition) return null;
    const mount = { attachment, initialAttachment: attachment, liveAttachment: true } as const;
    return graphs.scope.register(definition, mount, sceneEffects["host"].view());
  }
  #move(handle: number, at: Matrix) {
    this.scene.sceneEffects["graphs"]?.scope.updateAttachment(handle, at);
  }
}

/** Where the light under a unit lies, as wide as it is. */
function ringAt({ position: [x, y, z], size }: UnitView): Matrix {
  return [size, 0, 0, 0, 0, size, 0, 0, 0, 0, size, 0, x, y + 5, z, 1];
}

/**
 * Which effects are turned to the camera, and how. Those on a weapon or in a hand go with it. One on the body or on
 * those struck looks at the eye, and the rest away from it, as the one who acts does with the camera behind them.
 */
const facesOf = (mount: Mount): { turn: number } | undefined => {
  if (mount.on === "aim") return { turn: 180 };
  if (mount.on === "struck") return { turn: 0 };
  if (mount.on !== "actor" || mount.bone > 1) return undefined;
  return { turn: mount.bone === 1 ? 180 : 0 };
};

/** A place of a size, upright, that looks the way of a turn in degrees. */
function turned(turn: number, at: Vec3, size: number): Matrix {
  const [sin, cos] = [Math.sin((turn * Math.PI) / 180) * size, Math.cos((turn * Math.PI) / 180) * size];
  return [cos, 0, -sin, 0, 0, size, 0, 0, sin, 0, cos, 0, ...at, 1];
}

type Placing = Pick<ShownEffect, "offset" | "angles" | "scale">;
const composed = (mount: Matrix, { offset = [0, 0, 0], angles = [0, 0, 0], scale = 1 }: Placing): Matrix =>
  composeEffectAttachment(mount, { offset, angles, scaleWord: scale * 10 });

/** The turn that leads +z from one point to another. */
function facing(from: Vec3, to: Vec3): Matrix {
  const way = to.map((value, axis) => value - from[axis]);
  const long = Math.hypot(...way) || 1;
  const [x, y, z] = way.map((value) => value / long);
  const flat = Math.hypot(x, z) || 1;
  const right = [z / flat, 0, -x / flat];
  const up = [y * right[2], z * right[0] - x * right[2], -y * right[0]];
  return [...right, 0, ...up, 0, x, y, z, 0, 0, 0, 0, 1];
}
