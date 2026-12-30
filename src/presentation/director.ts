import type { Vec3 } from "@memoriaengine/runtime";
import type { FieldMap } from "../tactics/map.ts";
import type { Shot } from "./actions.ts";
import { sizeOf } from "./boardRenderer.ts";
import type { FieldCamera } from "./fieldCamera.ts";
import { cornerX, cornerZ, groundAt, tileSize } from "./space.ts";
import type { UnitView } from "./unitView.ts";

const radians = Math.PI / 180;
const pelvis = 2;
/** How far to each side of what is looked at must be clear, and how wide a unit is that stands in the way. */
const berth = 78;
const girth = 46;
/** How far round the camera is not led, but cut to. */
export const farRound = 75;
/** Half of what the lens takes in, over its distance. */
const spread = Math.tan(10 * radians);
type Post = { x: number; z: number; radius: number; top: number };

/**
 * Points the camera while an ability is shown: at the one who uses it, and then at those it strikes. A shot is laid
 * out for open ground, so where a hill, a tree or a unit is in its way it is taken from the other side, or higher.
 */
export class Director {
  readonly #props: Post[];
  #shots: readonly Shot[] = [];
  #next = 0;
  #since = 0;
  /** Whether the shot has come as far as it can, and how much of it was hidden from the first. */
  #stuck = false;
  #broken = 0;
  #yaw = 0;
  #actor?: UnitView;
  #struck: readonly UnitView[] = [];
  #at: Vec3 = [0, 0, 0];
  #view?: { yaw: number; pitch: number; distance: number };

  constructor(
    private readonly camera: FieldCamera,
    private readonly map: FieldMap,
    private readonly others: () => readonly UnitView[],
  ) {
    this.#props = map.props.flatMap((prop) => {
      const { width, height } = sizeOf(prop);
      if (height < 60) return [];
      const [x, z] = prop.at.map((along, axis) => along + 0.5 + (prop.offset?.[axis] ?? 0));
      const [atX, atZ] = [cornerX(map, x), cornerZ(map, z)];
      return [{ x: atX, z: atZ, radius: width * 0.42, top: groundAt(map, atX, atZ) + height }];
    });
  }

  get on() {
    return this.#shots.length > 0;
  }

  /** Begins on the first shot. `yaw` is the way the one who acts is turned, in degrees. */
  begin(shots: readonly Shot[], actor: UnitView, yaw: number, struck: readonly UnitView[]) {
    this.#shots = shots;
    this.#actor = actor;
    this.#struck = struck;
    this.#yaw = yaw;
    this.#next = 0;
    this.update(0);
  }

  /** Gives the camera back to the field. */
  end() {
    this.#shots = [];
    this.#view = undefined;
    this.camera.release(farRound);
  }

  /** Follows the action, by its own clock. */
  update(clock: number) {
    const coming = this.#shots[this.#next];
    if (coming && clock >= coming.at) {
      this.#next++;
      this.#since = 0;
      this.#stuck = false;
      this.#at = this.#subject(coming);
      this.#view = this.#find(coming, this.#next === 1);
      this.#broken = this.#blocked(coming, { ...this.#view, distance: this.#near(coming, 0) });
      // A shot from far round is cut to, a little way off, and comes in. On its way there it would go through things.
      const far = this.#next === 1 && Math.abs(this.camera.away(this.#view.yaw)) > farRound;
      this.#aim(coming, !!coming.cut || far, far ? 1.35 : 1);
      return;
    }
    const shot = this.#shots[this.#next - 1];
    if (!shot) return;
    if (!this.#stuck) this.#since++;
    if (shot.on === "actor") this.#at = this.#subject(shot);
    // It drifts no farther than where something would come before it.
    const { yaw, distance, pitch } = this.#view!;
    const drifted = {
      pitch,
      yaw: yaw + (shot.turns ?? 0) * (this.#since + 12),
      distance: this.#near(shot, this.#since + 12),
    };
    this.#stuck ||= this.#blocked(shot, drifted) > this.#broken;
    this.#aim(shot, false);
  }

  #near({ nears = 0, on }: Shot, since: number) {
    const wide = on === "struck" ? this.#breadth() : 0;
    return Math.max(this.#view!.distance, wide) * (1 - nears * Math.min(since, 400));
  }
  #aim(shot: Shot, cut: boolean, off = 1) {
    const { yaw, pitch } = this.#view!;
    const [turned, near] = [yaw + (shot.turns ?? 0) * this.#since, this.#near(shot, this.#since)];
    this.camera.shoot({ focus: this.#at, yaw: turned, pitch, distance: near * off }, cut);
  }

  /** What a shot looks at. One of those struck stands where it was as they were first looked at. */
  #subject({ on, lift = 0 }: Shot): Vec3 {
    if (on === "actor") {
      const actor = this.#actor!;
      const [x, y, z] = actor.bone(pelvis)?.slice(12, 15) ?? actor.position;
      return [x, Math.max(y, actor.position[1] + 40) + lift, z];
    }
    const sum = this.#struck.reduce((all, { position }) => all.map((v, axis) => v + position[axis]), [0, 0, 0]);
    const [x, y, z] = sum.map((value) => value / this.#struck.length);
    const tall = Math.max(...this.#struck.map(({ height }) => height));
    return [x, y + Math.max(55, tall * 0.45) + lift, z];
  }
  /** The distance that takes in all of those struck. */
  #breadth() {
    const [x, , z] = this.#at;
    const out = Math.max(...this.#struck.map(({ position }) => Math.hypot(position[0] - x, position[2] - z)));
    const tall = Math.max(...this.#struck.map(({ height }) => height));
    return Math.max(out + 130, tall * 1.15) / spread / 1.3;
  }

  /** The way nearest to that asked for from which nothing stands before what is looked at. */
  #find(shot: Shot, first: boolean) {
    const ahead = this.#yaw + (shot.on === "struck" ? 180 : 0);
    const { side } = shot;
    // A small one is seen from nearer.
    const distance = shot.distance * (shot.on === "actor" ? 0.5 + this.#actor!.height / 210 : 1);
    let best = { yaw: ahead + side, pitch: shot.pitch, distance };
    let least = Infinity;
    [side, -side, side * 1.5, -side * 1.5, side / 2, -side / 2, 90, -90, 125, -125].forEach((turn, order) => {
      [0, 7, 15, 25, 38].forEach((more, higher) => {
        const view = { yaw: ahead + turn, pitch: Math.min(60, shot.pitch + more), distance };
        // The first is come to from over the board: the shorter way there is the better.
        const swing = first ? Math.abs(this.camera.away(view.yaw)) / 40 : 0;
        const cost = this.#blocked(shot, view) * 12 + higher * 4 + order + swing;
        if (cost < least) [best, least] = [view, cost];
      });
    });
    return best;
  }

  /** How many of the lines to what is looked at are broken on their way to the eye. */
  #blocked({ on }: Shot, { yaw, pitch, distance }: { yaw: number; pitch: number; distance: number }) {
    const [sin, cos, level] = [Math.sin(yaw * radians), Math.cos(yaw * radians), Math.cos(pitch * radians)];
    const shown = on === "actor" ? [this.#actor!] : this.#struck;
    const units = this.others()
      .filter((view) => !shown.includes(view))
      .map(({ position: [x, y, z], height, size }) => ({ x, z, radius: girth * size, top: y + height }));
    const posts = [...this.#props, ...units];
    const [x, y, z] = this.#at;
    const each = this.#struck.map(({ position: [ax, ay, az] }) => [ax, ay + 55, az]);
    const near = [
      [x, y, z],
      [x, y - 45, z],
      [x + cos * berth, y, z - sin * berth],
      [x - cos * berth, y, z + sin * berth],
    ];
    return (on === "struck" ? [[x, y, z], ...each] : near).filter(([px, py, pz]) => {
      for (let gone = tileSize / 3; gone < distance; gone += 20) {
        const [ax, ay, az] = [px + sin * level * gone, py + Math.sin(pitch * radians) * gone, pz + cos * level * gone];
        if (ay > 700) return false;
        if (ay < groundAt(this.map, ax, az) + 6) return true;
        // Close to the eye a thing hides more.
        const room = gone > distance * 0.7 ? 1.7 : 1;
        if (posts.some((post) => ay < post.top && Math.hypot(ax - post.x, az - post.z) < post.radius * room))
          return true;
      }
      return false;
    }).length;
  }
}
