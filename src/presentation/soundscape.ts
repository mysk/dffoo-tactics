import type { Script } from "@memoriaengine/runtime/scripts";
import type { Skillset } from "../tactics/abilities.ts";
import { allSounds, falling, heard, landing, steps, taps, voices, type Track } from "./sounds.ts";

type Audio = Script["game"]["audio"];
type Sound = ReturnType<Audio["play"]>;
/** What someone is saying, and whether it is as they use an ability. */
type Saying = { sound: Sound; acting: boolean };
type Waiting = { left: number; play: () => void };
/** Whoever is heard: what they say, and whose side they are on. */
type Heard = { id: string; skills: Skillset; size: number; team: string };

/** Low enough that the loudest there is, Ultima over a whole party of foes, stays within what a speaker has. */
export const gains = { music: 0.26, sounds: 0.45, voices: 0.45, hurts: 0.32, taps: 0.42 };
/** Over so many seconds one track goes for another, and the words of an ability are cut off as it is over. */
const gives = 0.7;
const cuts = 0.25;
/** The updates between one splash or heavy step and the next, and between one cry of pain and the next. */
const paces = { water: 12, heavy: 26, hurt: 50 };
const kept = "dffoo-tactics.muted";

export const nameOf = (sound: string) => `Audio/Sounds/${sound}.m4a`;
const trackOf = (track: Track) => `Audio/Music/${track}.track`;

/** Whether the sound was last turned off in this browser. */
export function mutedIn(browser: Window) {
  try {
    return browser.localStorage.getItem(kept) === "yes";
  } catch {
    // A page that may keep nothing starts with its sound on.
    return false;
  }
}

/** All that is heard of a battle. Time in it is the battle's own, in updates. */
export class Soundscape {
  #track?: Track;
  #music?: { track: Track; sound: Sound };
  #saying = new Map<string, Saying>();
  #waiting: Waiting[] = [];
  /** What has begun in this update: several of the same at once would only be louder. */
  #begun = new Set<string>();
  #stepped = new Map<string, number>();
  #cried = new Map<string, number>();
  #updates = 0;
  #muted: boolean;
  /** Whether the browser lets this page sound before it is touched. */
  #free = false;

  constructor(
    private readonly audio: Audio,
    private readonly browser: Window,
    private readonly signal: AbortSignal,
  ) {
    this.#muted = mutedIn(browser);
    this.#ask();
  }

  /** Only an output that begins to run by itself tells that this page may sound untouched. */
  #ask() {
    const output = new AudioContext();
    const close = () => void (output.state !== "closed" && output.close().catch(() => {}));
    const heard = () => {
      if (output.state !== "running") return;
      this.#free = true;
      close();
    };
    output.addEventListener("statechange", heard);
    this.signal.addEventListener("abort", close, { once: true });
    heard();
  }

  /** Loads all of it. What cannot be read is left out, and said. */
  async prepare() {
    const tracks: Track[] = ["battle", "victory", "defeat"];
    const paths = [...allSounds().map(nameOf), ...tracks.map(trackOf)];
    const loaded = await Promise.allSettled(paths.map((path) => this.audio.load(path)));
    const failed = paths.filter((_, index) => loaded[index].status === "rejected");
    if (failed.length) console.warn(`These sounds could not be read, and are left out: ${failed.join(", ")}`);
  }

  /**
   * Whether anything can be heard. A browser may give a page no sound before it is touched, and would then play at
   * once all that had been asked for by then.
   */
  get #awake() {
    return this.#free || (this.browser.navigator.userActivation?.hasBeenActive ?? true);
  }

  update() {
    this.#updates++;
    this.#begun.clear();
    const due = this.#waiting.filter((each) => --each.left <= 0);
    this.#waiting = this.#waiting.filter(({ left }) => left > 0);
    for (const { play } of due) play();
    if (this.#music?.track === this.#track) return;
    this.#music?.sound.stop(gives);
    this.#music = undefined;
    if (!this.#track || !this.#awake) return;
    const sound = this.audio.play(trackOf(this.#track), {
      loop: true,
      gain: this.#muted ? 0 : gains.music,
      signal: this.signal,
    });
    this.#music = { track: this.#track, sound };
  }

  /** The music from now on, which goes round until there is other. */
  play(track: Track) {
    this.#track = track;
  }

  get muted() {
    return this.#muted;
  }
  /** Turns all of it off or on again. The browser keeps which. */
  mute() {
    this.#muted = !this.#muted;
    try {
      this.browser.localStorage.setItem(kept, this.#muted ? "yes" : "no");
    } catch {
      // A page that may keep nothing starts with its sound on.
    }
    this.#music?.sound.fade(this.#muted ? 0 : gains.music, 0.2);
    if (this.#muted) for (const { sound } of this.#saying.values()) sound.stop(0.1);
  }

  /** Answers a choice. */
  tap(kind: keyof typeof taps) {
    this.#sound(taps[kind], gains.taps);
  }

  /** What an ability sounds like, from so many updates before its motion begins. */
  act(ability: string, whose: Heard, lead: number) {
    const { sounds, says } = heard[ability] ?? { sounds: [] };
    for (const { at, sound } of sounds) this.#after(at + lead, () => this.#sound(sound));
    if (says) for (const { at, sound } of says) this.#after(at + lead, () => this.#say(whose, [sound], true));
    else this.#after(1 + lead, () => this.#says(whose, "attack", true));
  }
  /** An ability is over, and what its user still had to say of it. */
  acted({ id }: Heard) {
    const saying = this.#saying.get(id);
    if (saying?.acting) saying.sound.stop(cuts);
  }

  /** A blow lands: one of a number of them, the last of which is the great one. */
  blow(ability: string, by: Heard, index: number, count: number) {
    const { small, common, great } = landing[by.skills === "shantotto" ? "magic" : "sword"];
    // A common attack calls nothing of its own out, and ends on nothing great.
    const plain = !heard[ability]?.says;
    this.#sound(index === count - 1 && !plain ? great : count > 4 ? small : common);
  }

  hurt(whose: Heard, hard: boolean) {
    if (this.#saying.has(whose.id)) return;
    if (!hard && this.#updates - (this.#cried.get(whose.id) ?? -Infinity) < paces.hurt) return;
    this.#cried.set(whose.id, this.#updates);
    this.#says(whose, hard ? "reels" : "hurt", false, gains.hurts);
  }
  falls(whose: Heard) {
    this.#saying.get(whose.id)?.sound.stop(0.05);
    this.#says(whose, "falls");
    const { at, sound } = falling[whose.team === "party" ? "party" : "enemy"];
    this.#after(at, () => this.#sound(sound));
  }
  /** One of the party speaks, as the battle starts or is won. */
  speaks(whose: Heard, kind: "starts" | "wins") {
    this.#says(whose, kind);
  }

  /** A foot comes down, or a leap lands. */
  step({ id, size }: Heard, water: boolean, lands: boolean) {
    const heavy = size > 1;
    if (!lands) {
      if (!heavy && !water) return;
      const since = this.#updates - (this.#stepped.get(id) ?? -Infinity);
      if (since < (heavy ? paces.heavy : paces.water)) return;
      this.#stepped.set(id, this.#updates);
    }
    if (heavy) this.#sound(steps.heavy, gains.sounds * (lands ? 1 : 0.35));
    else if (lands) this.#sound(steps.lands, gains.sounds * 0.8);
    if (water) this.#sound(steps.water, gains.sounds * (lands ? 0.5 : 0.28));
  }

  /** Anything else, by its name. */
  effect(sound: string) {
    this.#sound(sound);
  }

  #after(left: number, play: () => void) {
    if (left <= 0) play();
    else this.#waiting.push({ left, play });
  }
  #sound(name: string, gain = gains.sounds) {
    if (this.#muted || !this.#awake || this.#begun.has(name)) return undefined;
    this.#begun.add(name);
    return this.audio.play(nameOf(name), { gain, signal: this.signal });
  }
  #says(whose: Heard, kind: "attack" | "hurt" | "reels" | "falls" | "starts" | "wins", acting = false, gain?: number) {
    const voice = voices[whose.skills as keyof typeof voices];
    this.#say(whose, voice?.[kind] ?? [], acting, gain);
  }
  /** Says one of these, in place of what they were saying. */
  #say({ id }: Heard, any: readonly string[], acting = false, gain = gains.voices) {
    const name = any[Math.floor(Math.random() * any.length)];
    const sound = name && this.#sound(name, gain);
    if (!sound) return;
    this.#saying.get(id)?.sound.stop(0.05);
    this.#saying.set(id, { sound, acting });
    void sound.ended.then(() => {
      if (this.#saying.get(id)?.sound === sound) this.#saying.delete(id);
    });
  }
}
