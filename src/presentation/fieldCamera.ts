import type { Vec3 } from "@memoriaengine/runtime";
import type { EntityHandle } from "@memoriaengine/runtime/scripts";

const radians = Math.PI / 180;
/** How far down it looks at the board, in degrees: from the lowest it goes to the highest, and where it begins. */
const pitches = [16, 28, 42, 58];
const boardPitch = 28;
const nearest = 1250;
const farthest = 3300;
/** How wide the lens is over the board, where depth is to be felt, and in a shot, which is laid out for a long one. */
const boardLens = 32;
const shotLens = 20;
/** What a shot of an ability is taken from: a point, the way round it in degrees, how far down and from how far. */
export type View = { focus: Vec3; yaw: number; pitch: number; distance: number; lens?: number };
/** The shorter way round from one turn to another. */
const around = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;
const ease = (from: number, to: number, share: number) => from + (to - from) * share;

/** Looks down on the board from one of its corners, and follows what it is told to. */
export class FieldCamera {
  /** Where it means to be. The camera eases to it. */
  #yaw = 45;
  #pitch = boardPitch;
  #distance = 2350;
  #close = 1;
  #focus: Vec3 = [0, 110, 0];
  #at: View = { yaw: 80, pitch: boardPitch, distance: 3200, focus: [0, 60, 0], lens: boardLens };
  #shot?: View;
  #eye: Vec3 = [0, 0, 0];

  constructor(
    private readonly entity: EntityHandle,
    private readonly display: () => { width: number; height: number },
  ) {}

  /** Follows a point, held in toward the middle so the board always fills the view. */
  follow([x, y, z]: Vec3) {
    this.#focus = [x * 0.62, y * 0.6 + 40, z * 0.62];
    this.#close = 1;
  }
  /** Looks at a point itself, from so much of its distance. */
  watch([x, y, z]: Vec3, close: number) {
    this.#focus = [x, y + 40, z];
    this.#close = close;
  }

  /** Leaves the board for a view of its own, at once or by moving there. */
  shoot(view: View, cut: boolean) {
    this.#shot = view;
    if (cut) this.#at = { lens: shotLens, ...view, focus: [...view.focus] };
  }
  /** Goes back to the board, at once where that is farther round than it is led. */
  release(led: number) {
    this.#shot = undefined;
    if (Math.abs(this.away(this.#yaw)) > led)
      this.#at = {
        lens: boardLens,
        focus: [...this.#focus],
        yaw: this.#yaw,
        pitch: this.#pitch,
        distance: this.#distance * 0.8,
      };
  }
  /** The way it stands from what it looks at, in degrees. */
  get yaw() {
    return this.#at.yaw;
  }
  /** How far round a turn is from where it stands. */
  away(yaw: number) {
    return around(this.#at.yaw, yaw);
  }

  /** Turns to the next corner of the board, one way or the other. */
  turn(way: 1 | -1) {
    this.#yaw = Math.round((this.#yaw - 45) / 90 + way) * 90 + 45;
  }

  /** Whether it can go higher over the board, or lower. */
  canRaise = (way: 1 | -1) => (way > 0 ? this.#pitch < pitches.at(-1)! : this.#pitch > pitches[0]);
  /** Goes to the next height over the board, up or down. */
  raise(way: 1 | -1) {
    const next =
      way > 0 ? pitches.find((pitch) => pitch > this.#pitch) : pitches.findLast((pitch) => pitch < this.#pitch);
    this.#pitch = next ?? this.#pitch;
  }

  /** Turns with a drag, and settles on the nearest corner as it is let go. */
  drag(across: number) {
    this.#yaw -= across * 0.32;
    this.#at.yaw = this.#yaw;
  }
  settle() {
    this.#yaw = Math.round((this.#yaw - 45) / 90) * 90 + 45;
  }

  zoom(by: number) {
    this.#distance = Math.max(nearest, Math.min(farthest, this.#distance * by));
  }

  update() {
    const at = this.#at;
    const to: View = this.#shot ?? {
      lens: boardLens,
      focus: this.#focus,
      yaw: this.#yaw,
      pitch: this.#pitch,
      distance: this.#distance * this.#close,
    };
    at.yaw += around(at.yaw, to.yaw) * 0.11;
    at.pitch = ease(at.pitch, to.pitch, 0.1);
    at.distance = ease(at.distance, to.distance, 0.09);
    at.focus = at.focus.map((value, axis) => ease(value, to.focus[axis], this.#shot ? 0.12 : 0.075)) as Vec3;
    const pitch = at.pitch * radians;
    const [flat, up] = [Math.cos(pitch) * at.distance, Math.sin(pitch) * at.distance];
    const [x, y, z] = at.focus;
    this.#eye = [x + Math.sin(at.yaw * radians) * flat, y + up, z + Math.cos(at.yaw * radians) * flat];
    this.entity.position.set(...this.#eye);
    const camera = this.entity.getComponent("camera")!;
    camera.target = [...at.focus];
    camera.fov = at.lens = ease(at.lens ?? boardLens, to.lens ?? shotLens, 0.1);
  }

  /** The ray from the eye through a point of the display, in its own pixels from the top left. */
  ray(x: number, y: number): { eye: Vec3; ray: Vec3 } {
    const { width, height, wide, tall } = this.#lens();
    const [across, over] = [((2 * x) / width - 1) * wide, (1 - (2 * y) / height) * tall];
    const { right, up, ahead } = this.#axes();
    return { eye: this.#eye, ray: ahead.map((value, axis) => value + right[axis] * across + up[axis] * over) as Vec3 };
  }

  /** Where a point of the world is seen, in the display's own pixels from the top left. */
  seen(point: Vec3): [x: number, y: number] {
    const { width, height, wide, tall } = this.#lens();
    const from = point.map((value, axis) => value - this.#eye[axis]);
    const along = (way: Vec3) => way.reduce((sum, value, axis) => sum + value * from[axis], 0);
    const { right, up, ahead } = this.#axes();
    const far = along(ahead);
    return [((along(right) / far / wide + 1) * width) / 2, ((1 - along(up) / far / tall) * height) / 2];
  }

  /** The display, and how far to the side and up its edges are at a distance of one. */
  #lens() {
    const { width, height } = this.display();
    const lens = this.entity.getComponent("camera")!;
    // As the renderer fits it: a wider display shows more at the sides, a narrower one is letterboxed.
    const framed = lens.aspect ?? width / height;
    const tall = Math.tan((lens.fov * radians) / 2);
    return {
      width,
      height,
      wide: tall * Math.max(framed, width / height),
      tall: tall / Math.min(1, width / height / framed),
    };
  }
  #axes(): Record<"right" | "up" | "ahead", Vec3> {
    const [sin, cos] = [Math.sin(this.#at.yaw * radians), Math.cos(this.#at.yaw * radians)];
    const [down, level] = [Math.sin(this.#at.pitch * radians), Math.cos(this.#at.pitch * radians)];
    return {
      right: [cos, 0, -sin],
      up: [-sin * down, level, -cos * down],
      ahead: [-sin * level, -down, -cos * level],
    };
  }
}
