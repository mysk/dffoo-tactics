import type { Ability } from "../tactics/abilities.ts";

/** What a row of the menu does. */
export type Choice = { name: string; can: boolean; does: "attack" | "abilities" | "undo" | "yes" | "no" } & Look;
/** The colour of its button, and the key that chooses it. */
type Look = { colour: keyof typeof colours; key: "A" | "B" | "X" | "Y" };
/** The pages of ETERNA's jewelled buttons: the left end, what goes between and the right end. */
const colours = {
  orange: { start: 14, middle: 13, end: 12 },
  green: { start: 17, middle: 16, end: 15 },
  blue: { start: 20, middle: 19, end: 18 },
};
export type Skill = { ability: Ability; can: boolean };

/** One of the lists: how wide it is, and how far its foot is from the foot of the display. */
type Place = { right: number; foot: number; width: number };
/** How high the rows of each are, and how many abilities are seen at once. */
const pitches = { menu: 64, book: 48 };
const seen = 7;
/** How far the menu stands up for the card of whom an ability is aimed at. */
const raised = 152;
const places: Record<"menu" | "book", Place> = {
  menu: { right: 12, foot: 12, width: 264 },
  book: { right: 16, foot: 88, width: 360 },
};
/** Pictures of the battle sheet for what an ability is. */
const pictures = { boost: 90, sword: 97, blows: 98, spell: 95, storm: 96 };

/** ETERNA's buttons: green for what helps, blue for one foe and orange for several. */
const buttons = { helps: 87, one: 86, several: 88 };

/** How an ability is pictured: the button it has, and what is on it. */
export const pictured = (ability: Ability, caster: boolean) => ({
  button: ability.power ? (ability.spread ? buttons.several : buttons.one) : buttons.helps,
  picture: pictureOf(ability, caster),
});

function pictureOf({ power, spread }: Ability, caster: boolean) {
  if (!power) return pictures.boost;
  return caster ? pictures[spread ? "storm" : "spell"] : pictures[spread ? "blows" : "sword"];
}

/** What a unit can do, as two lists: what to do at all, and over it its abilities, which scroll however many. */
export class Menu {
  choices: readonly Choice[] = [];
  skills: readonly Skill[] = [];
  /** Whether it stands over a card at the foot of the display. */
  raised = false;
  #kind = "";
  /** The row that is lit, the abilities first and then the choices. */
  #lit?: number;
  #pointer = "";
  #scroll = 0;
  #aim = 0;

  /** Gives it what it holds. Another `kind` of list starts at its top, with the first that can be chosen lit. */
  set(kind: string, choices: readonly Choice[], skills: readonly Skill[]) {
    if (kind !== this.#kind) {
      // What waits for a target keeps the light, so that the key for it never thinks again instead.
      const first = [...skills, ...choices].findIndex((row) => row.can || ("does" in row && row.does === "yes"));
      // Nor is going back lit where it is all there is: what is chosen then is on the field.
      const backs = [...skills, ...choices].every((row) => "does" in row && row.does === "no");
      this.#lit = backs ? undefined : Math.max(0, first);
      this.#pointer = "";
      this.#scroll = this.#aim = 0;
    }
    this.#kind = kind;
    this.choices = choices;
    this.skills = skills;
  }
  /** Lights the row under the pointer as it moves, by where it is from the foot at the right of the display. */
  point(left: number, up: number) {
    const at = `${left.toFixed()},${up.toFixed()}`;
    if (at === this.#pointer) return;
    this.#pointer = at;
    this.#lit = this.#rowAt("book", left, up) ?? this.#rowAt("menu", left, up) ?? this.#lit;
  }
  /** Lights the next row, or the one before. */
  step(way: 1 | -1) {
    const count = this.skills.length + this.choices.length;
    if (!count) return;
    this.#lit = this.#lit === undefined ? (way > 0 ? 0 : count - 1) : (this.#lit + way + count) % count;
    if (this.#lit >= this.skills.length) return;
    const { book } = pitches;
    this.#aim = Math.min(this.#lit * book, Math.max(this.#aim, (this.#lit + 1 - seen) * book));
  }
  scroll(by: number) {
    this.#aim = Math.max(0, Math.min(this.#deep, this.#aim + by));
  }
  update() {
    this.#scroll += (this.#aim - this.#scroll) * 0.3;
  }
  /** Whether a point is on the abilities. */
  over = (left: number, up: number) => this.#within("book", left, up) !== undefined;
  get lit(): Choice | Skill | undefined {
    return this.#lit === undefined ? undefined : [...this.skills, ...this.choices][this.#lit];
  }
  /** What is under a tap, by how far down the list it is. */
  tapped = (list: "menu" | "book", down: number): Choice | Skill | undefined =>
    list === "menu"
      ? this.choices[Math.floor(down / pitches.menu)]
      : this.skills[Math.floor((down + this.#scroll) / pitches.book)];

  rows = () =>
    this.choices.map(({ name, can, colour }, index) => {
      const lit = can && this.#lit === this.skills.length + index;
      return { name, can, cannot: !can, lit, ...colours[colour] };
    });
  abilities = (caster: boolean) =>
    this.skills.map(({ ability, can }, index) => ({
      name: ability.name,
      cost: ability.mp ? `${ability.mp} MP` : "",
      note: ability.note,
      ...pictured(ability, caster),
      can,
      cannot: !can,
      lit: this.#lit === index,
      unlit: this.#lit !== index,
    }));
  size = (list: "menu" | "book"): [number, number] => [places[list].width, this.#high(list)];
  /** The panel behind a list, six units out from its rows all round. A row is four short of the next. */
  behind = (list: "menu" | "book"): [number, number] => [places[list].width + 12, this.#high(list) + 8];
  get at(): [number, number] {
    return [0, -this.#scroll];
  }
  /** Where the menu stands from the foot of the display, and its heading over it. */
  get stands(): [number, number] {
    return [0, this.raised ? -raised : 0];
  }
  get heading(): [number, number] {
    return [0, this.stands[1] - this.#high("menu")];
  }
  get long() {
    return this.#deep > 0;
  }
  get thumb() {
    const high = this.#high("book");
    const size = (high * seen) / Math.max(seen, this.skills.length);
    return { size: [4, size], at: [0, this.#deep && (this.#scroll / this.#deep) * (high - size)] };
  }

  get #deep() {
    return Math.max(0, this.skills.length - seen) * pitches.book;
  }
  #high = (list: "menu" | "book") =>
    pitches[list] * (list === "menu" ? this.choices.length : Math.min(seen, this.skills.length));
  /** How far down a list a point is, where it is on it. */
  #within(list: "menu" | "book", left: number, up: number): number | undefined {
    const { right, width } = places[list];
    const foot = places[list].foot + (list === "menu" && this.raised ? raised : 0);
    const down = this.#high(list) + foot - up;
    return left >= right && left < right + width && down >= 0 && down < this.#high(list) ? down : undefined;
  }
  #rowAt(list: "menu" | "book", left: number, up: number): number | undefined {
    const down = this.#within(list, left, up);
    if (down === undefined) return undefined;
    return list === "book"
      ? Math.floor((down + this.#scroll) / pitches.book)
      : this.skills.length + Math.floor(down / pitches.menu);
  }
}
