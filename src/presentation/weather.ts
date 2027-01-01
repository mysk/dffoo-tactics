import { openResource } from "@memoriaengine/formats/content";
import { createEffectStripDevice, createParticleDevice, loadResidentStripBank } from "@memoriaengine/formats/xf1g";
import type { GraphicsDevice } from "@memoriaengine/graphics";
import type { Mat4, Vec3 } from "@memoriaengine/math";
import type { FieldMap } from "../tactics/map.ts";
import type { Frame } from "./litFrame.ts";
import { groundAt } from "./space.ts";
import { sun, unit } from "./sun.ts";

type Read = (name: string) => Promise<{ bytes: Uint8Array }>;
type Device = ReturnType<typeof createParticleDevice>;
type Random = Parameters<typeof createParticleDevice>[1];
type Scene = ReturnType<Device["openScene"]>;
type Strip = ReturnType<Scene["render"]>["strips"][number];
type View = Parameters<Scene["render"]>[0];

/** The weather of the original's own woodland, where its scenes are played: leaves on the wind, and columns of light. */
const [bank, effect] = ["_EffStg000.bin.dz", 119];
/** Where over the field its leaves are carried, in the world's units. */
const places = [
  [-340, -420],
  [360, 380],
] as const;
/** The wind gets up now and then, and carries leaves by for a little while: seconds. */
const gusts = { every: 31, first: 9, last: 7, rise: 1.6 };
const leafSize = 1.7;
/** Where its columns of light come down at first, around the field so that there are some behind it from every side. */
const columns = [
  [-820, -420],
  [-260, -760],
  [430, -640],
  [900, -60],
  [610, 620],
  [-60, 860],
  [-760, 480],
  [90, -90],
] as const;
/** How strong a column is at its height, half its breadth, and the seconds it takes to come, go and come again. */
const light = { strong: 0.5, half: 125, round: 19 };
/** All of them come from one point toward the sun, but steeper, and turn about the field under it: radians a second. */
const source = unit([sun[0] * 0.5, 1, sun[2] * 0.5]).map((value) => value * 4600) as Vec3;
const turning = 0.022;
/** How far up a column goes, and how far under the ground it is lost. */
const [reach, lost] = [1450, 200];

/** The light that comes down on a field, and what the wind carries over it. */
export class Weather {
  #device?: Device;
  #scene?: Scene;
  #strips?: ReturnType<typeof createEffectStripDevice>;
  #effect?: Parameters<Scene["register"]>[0];
  #begun = false;
  #time = 0;
  /** The card the original makes its light of. */
  #card?: Strip;
  #disposed = false;

  constructor(
    private readonly graphics: GraphicsDevice,
    private readonly map: FieldMap,
    private readonly random: Random,
  ) {}

  async load(read: Read): Promise<void> {
    const { bytes } = await read(bank);
    const { sourceSha256 } = await openResource(bank, bytes);
    const { definitions, pages } = await loadResidentStripBank(bytes, [effect], bank, sourceSha256);
    if (this.#disposed) return;
    this.#effect = definitions.get(effect);
    this.#strips = createEffectStripDevice(this.graphics, pages);
    this.#device = createParticleDevice(1 / 60, this.random);
    this.#scene = this.#device.openScene();
  }

  /** `seconds` is how long it has been since the last time. */
  advance(view: View, seconds: number): void {
    const [scene, blows] = [this.#scene, this.#effect];
    if (!scene || !blows) return;
    if (!this.#begun)
      for (const [x, z] of places)
        scene.register(blows, { attachment: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, z, 1] }, view);
    this.#begun = true;
    this.#time += seconds;
    scene.advance(view);
  }

  /** Draws it over what is there, seen from `eye`. Answers the draws made. */
  draw(frame: Frame, camera: Mat4, view: View, eye: Vec3, close: boolean): number {
    if (!this.#scene || !this.#strips || !this.#begun) return 0;
    const blown = this.#time - gusts.first;
    const since = blown < 0 ? 0 : blown % gusts.every;
    const gust = smooth(0, gusts.rise, since) * (1 - smooth(gusts.last, gusts.last + gusts.rise, since));
    const drawn = this.#scene.render(view).strips.flatMap((strip): Strip[] => {
      if (strip.material.blend === "additive") {
        this.#card ??= strip;
        return [];
      }
      return gust > 0 ? [this.#leaf(strip, gust, close ? 1 : leafSize)] : [];
    });
    if (this.#card) drawn.push(...columns.map((at, index) => this.#column(this.#card!, at, index, eye)));
    return drawn.length ? this.#strips.draw(frame, camera, drawn) : 0;
  }

  /**
   * A column of light. The original's are flat cards for one camera, thin or glaring from elsewhere. One of these
   * stands where it is as the board turns, and shows the eye its breadth from every side.
   */
  #column(card: Strip, [east, south]: readonly [number, number], index: number, eye: Vec3): Strip {
    const [sin, cos] = [Math.sin(this.#time * turning), Math.cos(this.#time * turning)];
    const [x, z] = [east * cos - south * sin, east * sin + south * cos];
    const ground: Vec3 = [x, groundAt(this.map, x, z), z];
    const up = unit(source.map((value, axis) => value - ground[axis]) as Vec3);
    const away = eye.map((value, axis) => value - ground[axis]) as Vec3;
    const side = unit(cross(up, away));
    const wide = light.half * (0.75 + 0.5 * ((index * 0.62) % 1));
    const comes = smooth(-0.15, 0.9, Math.sin((this.#time / light.round + index * 0.38) * Math.PI * 2));
    // It parts before an eye that comes near it.
    const near = Math.hypot(...cross(up, away));
    const seen = light.strong * comes * smooth(500, 1100, near);
    const corner = (way: number, high: number) =>
      ground.map((value, axis) => value + side[axis] * wide * way * (high > 0 ? 0.7 : 1.1) + up[axis] * high);
    return {
      ...card,
      positions: Float32Array.from([
        ...corner(-1, reach),
        ...corner(-1, -lost),
        ...corner(1, reach),
        ...corner(1, -lost),
      ]),
      colors: card.colors.map((value, at) => (at % 4 === 3 ? 255 * seen : value)),
    };
  }

  /** A leaf, which goes over the ground wherever the ground is. */
  #leaf(strip: Strip, strong: number, size: number): Strip {
    const { positions, colors } = strip;
    const corners = positions.length / 3;
    const middle = [0, 1, 2].map((axis) => {
      let sum = 0;
      for (let i = axis; i < positions.length; i += 3) sum += positions[i];
      return sum / corners;
    });
    const over = groundAt(this.map, middle[0], middle[2]) + 24 + Math.max(0, middle[1] + 60) * 0.9;
    return {
      ...strip,
      colors: colors.map((value, index) => (index % 4 === 3 ? value * strong : value)),
      positions: positions.map((value, index) => {
        const axis = index % 3;
        return (axis === 1 ? over : middle[axis]) + (value - middle[axis]) * size;
      }),
    };
  }

  dispose(): void {
    this.#disposed = true;
    this.#device?.dispose();
    this.#strips?.dispose();
  }
}

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const smooth = (from: number, to: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
