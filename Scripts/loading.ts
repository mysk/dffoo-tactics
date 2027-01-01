import { Script } from "@memoriaengine/runtime/scripts";
import { pictures } from "../src/presentation/loading.ts";
import { progress } from "../src/progress.ts";
import { levelOf, levels } from "../src/tactics/levels.ts";
import { taps } from "../src/presentation/sounds.ts";
import { gains, mutedIn, nameOf } from "../src/presentation/soundscape.ts";

/** The updates the screen takes to lift. */
const lift = 24;
/** The updates the title takes to give way to the loading screen, and "Tap to Start" to come and go once. */
const parts = 20;
const pulse = 110;
const lifting = Array.from({ length: lift + 1 }, (_, step) => (256 * step) / lift);

/**
 * The loading screen, which is up until the battle says that it can be played. It is the game's Loading as one scene
 * is left for another, and covers a battle that is opened directly, as Play in the Editor does.
 *
 * Where the game starts from its first scene the title stands over it, while the battle is loaded behind. It asks for a
 * tap, which is also what a browser wants before a page may sound.
 */
export class Loading extends Script {
  static label = "Loading Screen";
  static target = "application" as const;

  #cover?: () => void;
  /** How much of its own cover is left, in updates. */
  #own = lift;
  #picture = Math.floor(Math.random() * pictures.length);
  /** Whether the title is up: not known until there is a scene, and then only over the first. */
  #title?: boolean;
  /** Of the title, once tapped, over a battle that is still to load. It stays whole over one that is ready. */
  #left = parts;
  #ready = false;
  #updates = 0;
  /** Which of a battle's tips is shown, as a share of them. */
  #tip = Math.random();

  onStart() {
    const { loading } = this.game;
    const removed = loading.present({ lift: () => lifting });
    this.#cover = loading.cover();
    // The overlay is read as the first value is bound to it, for which the project's files have to be open.
    if (this.game.library) this.#bind();
    else this.game.onLibraryChange(() => this.#bind(), this.signal);
    this.game.provide("title", () => this.#title === true);
    const listen = { signal: this.signal };
    this.#canvas.addEventListener("pointerup", () => this.#start(), listen);
    this.#canvas.ownerDocument.addEventListener(
      "keydown",
      ({ key, ctrlKey, altKey, metaKey }) => {
        if ((key.length === 1 || key === "Enter") && !ctrlKey && !altKey && !metaKey) this.#start();
      },
      listen,
    );
    return () => {
      removed();
      this.#uncover();
    };
  }

  get #canvas() {
    return this.runtime.canvas;
  }

  /** The title is tapped. */
  #start() {
    if (!this.#title || !this.game.overlay.interface.ready) return;
    this.#title = false;
    this.#ready = this.game.loading.status().ready;
    if (!mutedIn(window)) this.game.audio.play(nameOf(taps.yes), { gain: gains.taps });
  }

  #bind() {
    const { loading, overlay } = this.game;
    const ui = overlay.interface;
    const level = () => loading.plate?.level ?? this.#own / lift;
    ui.bind("loading-shown", () => level() > 0);
    ui.bind("loading-level", level);
    pictures.forEach((name, index) => ui.bind(`loading-${name}`, () => index === this.#picture));
    ui.bind("title-shown", () => this.#title === true || (this.#title === false && this.#left > 0));
    // Under a title that gives way to the battle itself nothing of the loading screen may show through.
    ui.bind("plate-shown", () => !this.#title && !this.#ready);
    ui.bind("title-level", () => this.#left / parts);
    ui.bind("title-start", () => (this.#title ? 0.65 - 0.35 * Math.cos((this.#updates / pulse) * 2 * Math.PI) : 0));
    const battle = () => levelOf(progress.heading) ?? levels[0];
    ui.bind("loading-place", () => battle().name);
    ui.bind("loading-tip", () => battle().tips[Math.floor(this.#tip * battle().tips.length)]);
  }

  onUpdate() {
    const { loading, interface: screen, scenes } = this.game;
    this.#updates++;
    if (this.#title === undefined && scenes.active !== undefined && scenes.active === "start") this.#title = true;
    if (this.#title === false && !this.#ready && this.#left > 0) this.#left--;
    if (!this.#cover) return;
    // A change of scene has a cover of the player's own, once it can be shown.
    if (loading.reveal !== "done") {
      if (loading.plate) this.#uncover();
      return;
    }
    const { ready, reason } = loading.status();
    if (reason) this.game.reportError(new Error(reason));
    if (reason || (ready && screen.ready && --this.#own <= 0)) this.#uncover();
  }

  #uncover() {
    this.#own = 0;
    this.#cover?.();
    this.#cover = undefined;
  }
}
