import { sceneRendering, type SceneRenderer } from "@memoriaengine/formats/g1m";
import { createFactoryRandom } from "@memoriaengine/formats/xf1g";
import type { ContentReader, Runtime, RuntimeExtension } from "@memoriaengine/runtime";
import type { Mat4 } from "@memoriaengine/math";
import { readMap, type FieldMap, type MapData } from "../tactics/map.ts";
import { effectSockets } from "./actions.ts";
import { BoardRenderer } from "./boardRenderer.ts";
import { LitFrame } from "./litFrame.ts";
import { sunCamera, sunEye } from "./sun.ts";
import { Weather } from "./weather.ts";

const id = "dffoo-tactics-field";
/** The map of each battle, by the name of its scene. */
const maps: Record<string, MapData> = Object.fromEntries(
  Object.entries(import.meta.glob<MapData>("../../Config/Maps/*.json", { eager: true, import: "default" })).map(
    ([path, map]) => [path.replace(/^.*\/|\.json$/g, ""), map],
  ),
);
/** The board of a scene, where it is a battlefield. */
export const mapOf = (scene: string): FieldMap | undefined => maps[scene] && readMap(maps[scene]);

/**
 * The chance all effects draw on. The engine gives its own up for good the first time an effect does something it
 * cannot follow exactly, and starts no effect after that. A battle only has to look right, so this one is kept.
 */
function lastingRandom() {
  const random = createFactoryRandom(0, true);
  random.lose = () => {};
  return random;
}

/**
 * Draws a scene that is a battlefield. It takes the engine's scene renderer, so that the board goes down between
 * the stage and the characters: their shadows are blended onto whatever has been drawn before them. All of it goes
 * into a picture of its own, which is lit as one before it is shown.
 */
class FieldExtension implements RuntimeExtension {
  readonly id = id;
  map?: FieldMap;
  /** How far the field is darkened behind the effects, from 0 to 1. It eases to what it is set to. */
  dusk = 0;
  /** How much nearer effects are held to be, as a share of how far off the camera is. */
  pull = boardPull;
  #dusk = 0;
  /** The effects that lie on the ground, under the characters. */
  rings: ReadonlySet<number> = new Set();
  board?: BoardRenderer;
  #weather?: Weather;
  #frame?: LitFrame;
  scene!: SceneRenderer;
  #loading?: Promise<void>;
  #content?: ContentReader;

  initialize(runtime: Runtime) {
    this.scene = sceneRendering(runtime).take();
    this.scene.setEffectSockets(effectSockets);
    this.scene.particleRandom = lastingRandom();
    return () => {
      this.board?.dispose();
      this.#weather?.dispose();
      this.#frame?.dispose();
    };
  }

  contentChanged(runtime: Runtime, content: ContentReader | undefined) {
    this.#content = content;
    if (this.scene.setProvider(content)) this.scene.setScene(runtime.scene);
    this.#load();
    runtime.render();
  }

  sceneChanged(runtime: Runtime, scene: Runtime["scene"]) {
    this.scene.setScene(scene);
    this.board?.dispose();
    this.#weather?.dispose();
    this.dusk = this.#dusk = 0;
    this.pull = boardPull;
    this.map = mapOf(scene.id);
    this.board = this.map && new BoardRenderer(runtime.device, this.map);
    this.#weather = this.map?.mood.weather ? new Weather(runtime.device, this.map, lastingRandom()) : undefined;
    this.#load();
  }

  update(_runtime: Runtime, seconds: number) {
    if (this.board) this.board.time += seconds;
    this.#dusk += (this.dusk - this.#dusk) * 0.117;
    this.scene.advance();
    this.#weather?.advance(this.scene.sceneEffects["host"].view(), seconds);
  }

  prepare(_runtime: Runtime, world: Parameters<SceneRenderer["prepare"]>[0]) {
    this.scene.prepare(world);
  }

  draw(runtime: Runtime, shown: Parameters<NonNullable<RuntimeExtension["draw"]>>[1]) {
    const { viewProjection, eye, right, up, view, near, far } = shown;
    const { scene, board } = this;
    const lights = scene.stage?.lights?.stage;
    const lit = board && (this.#frame ??= new LitFrame(runtime.device));
    const begun = lit?.begin(shown, (frame) => {
      scene.setFrame(frame);
      return board!.drawShade(frame) + scene.drawCharacters(sunCamera, sunEye, [], { lights });
    });
    const frame = begun?.frame ?? shown;
    let draws = begun?.draws ?? 0;
    const bounds: Parameters<SceneRenderer["drawCharacters"]>[2] = [];
    scene.setFrame(frame);
    scene.setView(viewProjection, eye, right, up, view, near, far);
    draws += scene.drawProps(viewProjection, false);
    draws += scene.drawStage(viewProjection, false);
    draws += scene.drawStage(viewProjection, true);
    draws += board?.draw(frame, viewProjection, nearer(viewProjection, near, far, 0.0015), eye, right) ?? 0;
    // Only the scenery darkens. Those who act and those struck keep all of their light.
    if (lit && this.#dusk > 0.004) draws += lit.dim(this.#dusk);
    const { rings } = this;
    draws += scene.sceneEffects.draw(nearer(viewProjection, near, far, 0.012), (handle) => rings.has(handle));
    draws += scene.drawCharacters(viewProjection, eye, bounds, { lights });
    draws += board?.drawOver(frame, viewProjection, right, up) ?? 0;
    draws += scene.drawProps(viewProjection, true);
    if (lit) draws += lit.show(viewProjection, board!.time, board!.half, 1 - this.#dusk, this.map!.mood.light);
    // Effects are light themselves, painted as they are to be seen: the field's own does not fall on them.
    scene.setFrame(shown);
    draws +=
      this.#weather?.draw(
        shown,
        nearer(viewProjection, near, far, 0.012),
        scene.sceneEffects["host"].view(),
        eye,
        !!board?.life.grounded,
      ) ?? 0;
    draws += scene.sceneEffects.draw(nearer(viewProjection, near, far, this.pull), (handle) => !rings.has(handle));
    return { draws, bounds };
  }

  /** What was held on the device went with it. */
  deviceLost() {
    this.#frame = undefined;
  }

  /** Makes the board again as it stood. The weather and the scene's renderer see to their own. */
  deviceRestored(runtime: Runtime) {
    const { board, map } = this;
    if (!board || !map) return;
    const { marks, arrows, edged, time, feet, life } = board;
    this.board = Object.assign(new BoardRenderer(runtime.device, map), { marks, arrows, edged, time, feet, life });
    const content = this.#content;
    return content?.readResource ? this.board.load((name) => content.readResource!(name)) : undefined;
  }

  async ready() {
    await Promise.all([this.scene.ready(), this.#loading]);
  }

  #load() {
    const content = this.#content;
    if (!this.board || !content?.readResource) return;
    const read = (name: string) => content.readResource!(name);
    this.#loading = Promise.all([this.board.load(read), this.#weather?.load(read)]).then(() => {});
  }
}

/** What clears the ground from over the board, and from close by and low down. */
export const boardPull = 0.1;
export const closePull = 0.2;
/**
 * The camera with all it draws as large and where it was, but nearer in depth. Effects are flat pictures turned to
 * the eye, made for a camera near the ground: from up here their lower halves would be cut off by it.
 */
function nearer(camera: Mat4, near: number, far: number, pull: number): Mat4 {
  const moved = new Float32Array(camera);
  moved[14] -= ((2 * far * near) / (far - near)) * pull;
  return moved;
}

export const createField = () => new FieldExtension();
export function fieldOf(runtime: Runtime): FieldExtension {
  const found = runtime.extension(id);
  if (!found) throw new Error("This runtime draws no battlefield.");
  return found as FieldExtension;
}
