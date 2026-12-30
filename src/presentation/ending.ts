export type Result = "Victory" | "Defeat";

/** The updates each part of the window takes to come in, and how far the parts are after one another. */
const comes = 22;
const apart = 7;
/** The updates it all takes to go. */
const goes = 20;
/** The most the words may take, should they never come to rest. */
const longest = 260;

const share = (age: number, over: number) => Math.max(0, Math.min(1, age / over));
/** Quick at first and slow at last. */
const eased = (at: number) => 1 - (1 - at) ** 3;
/** The same, but a little past its place and back. */
const sprung = (at: number) => 1 + 2.4 * (at - 1) ** 3 + 1.4 * (at - 1) ** 2;

/** How a battle ends: the words across the display, and then the window, one part after another. */
export class Ending {
  result?: Result;
  turns = 0;
  /** Which of the party still stand, in the order they are shown. */
  standing: readonly boolean[] = [];
  #age = 0;
  /** The updates since the window began to come in, or none while the words are up. */
  #window?: number;
  /** The updates left of its going. */
  #going = 0;

  start(result: Result, turns: number, standing: readonly boolean[]) {
    Object.assign(this, { result, turns, standing });
    this.#age = this.#going = 0;
    this.#window = undefined;
  }
  /** Puts the words away and brings the window in. */
  skip() {
    this.#window ??= 0;
  }
  leave() {
    this.#going = goes;
  }
  /** `spoken` once the words have gone by themselves. */
  update(spoken: boolean) {
    if (this.#going && !--this.#going) this.result = undefined;
    if (!this.result) return;
    this.#age++;
    if (this.#window !== undefined) this.#window++;
    else if ((spoken && this.#age > 10) || this.#age > longest) this.skip();
  }

  /** Whether the words are up. */
  get speaks() {
    return !!this.result && this.#window === undefined;
  }
  get shown() {
    return !!this.result && this.#window !== undefined;
  }
  /** Whether its button can be pressed. */
  get asks() {
    return this.shown && !this.#going && this.#window! > comes;
  }
  /** How dark it is behind. */
  get shade() {
    return this.result ? eased(share(this.#age, 40)) * this.#left : 0;
  }
  get alpha() {
    return eased(share(this.#window ?? 0, comes * 0.7)) * this.#left;
  }
  /** Where the whole of it stands from its place. */
  get at(): [number, number] {
    return [0, 46 * (1 - eased(share(this.#window ?? 0, comes)))];
  }
  /** One of the parts that follow, by its number from 0. */
  part(index: number) {
    const at = share((this.#window ?? 0) - 8 - index * apart, comes);
    return { alpha: eased(at), at: [0, 34 * (1 - sprung(at))] as [number, number], grow: 0.9 + 0.1 * sprung(at) };
  }
  /** The light on the words of the window, which swells and sinks. */
  get glow() {
    return 0.2 + 0.2 * Math.sin(this.#age * 0.045);
  }
  get #left() {
    return this.#going ? this.#going / goes : 1;
  }
}
