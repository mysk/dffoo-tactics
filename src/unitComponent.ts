import { registerComponent } from "@memoriaengine/runtime";
import { elements, resistances, skillsets, type Element, type Resistance, type Skillset } from "./tactics/abilities.ts";
import type { Direction } from "./tactics/map.ts";

/** What makes an entity a unit of the battle: its side, the tile it starts on and how it moves. */
export type UnitComponent = {
  type: "unit";
  team: "party" | "enemy";
  x: number;
  z: number;
  facing: Direction;
  /** How many tiles wide it is: 2 takes up four. */
  size: 1 | 2;
  move: number;
  jump: number;
  speed: number;
  hp: number;
  mp: number;
  /** The strength of its blows and spells, which an ability's own power is a share of. */
  power: number;
  /** The element that hurts it more. */
  weak: Element | "none";
  /** Whose abilities it has. */
  skills: Skillset;
  /** How it goes on foot: one of the gaits of the presentation. */
  gait: "run" | "patter" | "goblin" | "skeleton" | "giant";
  portrait: string;
  /** What it takes half of. */
  resists: Resistance;
  /**
   * What sets it apart: a fuse that a blow lights, wings, a blow back as its HP falls past a half and a fifth, an orb
   * that has to be kept up, or coming back after it has fallen.
   */
  trait: Trait;
};
export const traits = ["none", "volatile", "flying", "wrathful", "orb", "returning"] as const;
export type Trait = (typeof traits)[number];
declare module "@memoriaengine/runtime" {
  interface ComponentTypes {
    unit: UnitComponent;
  }
}
const whole = (label: string, min: number) => ({ label, kind: "number", integer: true, min }) as const;

registerComponent({
  type: "unit",
  label: "Unit",
  icon: "character",
  properties: {
    team: { label: "Side", kind: "choice", options: ["party", "enemy"] },
    x: whole("Tile X", 0),
    z: whole("Tile Z", 0),
    facing: { label: "Facing", kind: "choice", options: ["n", "e", "s", "w"] },
    size: { label: "Tiles wide", kind: "number", integer: true, min: 1, max: 2 },
    move: whole("Move", 0),
    jump: whole("Jump", 0),
    speed: whole("Speed", 1),
    hp: whole("HP", 1),
    mp: whole("MP", 0),
    power: whole("Power", 0),
    weak: { label: "Weak to", kind: "choice", options: ["none", ...elements] },
    skills: { label: "Abilities", kind: "choice", options: Object.keys(skillsets) },
    gait: { label: "Gait", kind: "choice", options: ["run", "patter", "goblin", "skeleton", "giant"] },
    portrait: { label: "Portrait", kind: "file", suffixes: [".g1t", ".g1t.dz"] },
    resists: { label: "Resists", kind: "choice", options: [...resistances] },
    trait: { label: "Trait", kind: "choice", options: [...traits] },
  },
  defaults: {
    type: "unit",
    team: "party",
    x: 0,
    z: 0,
    facing: "s",
    size: 1,
    move: 4,
    jump: 3,
    speed: 6,
    hp: 100,
    mp: 0,
    power: 20,
    weak: "none",
    skills: "none",
    gait: "run",
    portrait: "",
    resists: "none",
    trait: "none",
  },
});
