import type { Vec3 } from "@memoriaengine/runtime";
import { Script } from "@memoriaengine/runtime/scripts";
import { ActionPlayer } from "../src/presentation/actionPlayer.ts";
import { shows } from "../src/presentation/actions.ts";
import { Ending } from "../src/presentation/ending.ts";
import { apart, letterOf, TurnStrip } from "../src/presentation/hud.ts";
import { Menu, pictured, type Choice, type Skill } from "../src/presentation/menu.ts";
import { iconAt, type Icon } from "../src/presentation/statusIcons.ts";
import { Director } from "../src/presentation/director.ts";
import { FieldCamera } from "../src/presentation/fieldCamera.ts";
import { boardPull, closePull, fieldOf } from "../src/presentation/fieldExtension.ts";
import type { Mark } from "../src/presentation/boardRenderer.ts";
import type { Stir } from "../src/presentation/life.ts";
import { facingYaw, groundAt, tileAlong, tileSize } from "../src/presentation/space.ts";
import { recovers, suffering } from "../src/presentation/sounds.ts";
import { Soundscape } from "../src/presentation/soundscape.ts";
import { UnitView } from "../src/presentation/unitView.ts";
import { progress, reach } from "../src/progress.ts";
import {
  exAfter,
  exBoost,
  exFull,
  exGains,
  fuseTurns,
  levelAfter,
  levelOf,
  levels,
  orbAfter,
  returnsAfter,
  wrathsPassed,
  type Level,
} from "../src/tactics/levels.ts";
import {
  aimable,
  blast,
  damage,
  distance,
  left,
  mpGain,
  plan,
  poisonDamage,
  shareOut,
  sideStruck,
  skillsets,
  statusNames,
  struck,
  wearOff,
  type Ability,
  type Fighter,
  type Skillset,
  type Status,
} from "../src/tactics/abilities.ts";
import {
  covers,
  directions,
  places,
  steps,
  toward,
  type Direction,
  type FieldMap,
  type Tile,
} from "../src/tactics/map.ts";
import { approach, destinations, pathTo, type Reached } from "../src/tactics/movement.ts";
import { forecast, fullCharge, nextTurn, turnCost } from "../src/tactics/turns.ts";
import type { UnitComponent } from "../src/unitComponent.ts";

type Unit = Omit<UnitComponent, "type"> &
  Fighter & {
    id: string;
    name: string;
    ct: number;
    size: number;
    view: UnitView;
    maxMp: number;
    gauge: Gauge;
    flying: boolean;
    boost: number;
    /** Its own turns before it goes off, or none while its fuse is not lit. */
    fuse: number;
    /** Its EX gauge, and how many times it has filled it. */
    ex: number;
    filled: number;
    /** How many of the shares of its HP it has struck back at. */
    wraths: number;
    /** The turn it fell in. */
    downAt: number;
    /** The update each of its statuses came at. */
    since: Partial<Record<Status, number>>;
  };
/** `yes` settles what is being chosen, or waits. `no` goes back a step. */
type Command =
  | { kind: "tile"; tile: Tile }
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "look"; unit: Unit }
  | { kind: "book" }
  | { kind: "ability"; ability: Ability };
/** The life of a unit over its head, as the interface shows it. */
type Gauge = {
  at: [number, number];
  share: number;
  sheet: number;
  shown: boolean;
  until: number;
  blows: number;
};
type Aim = { ability: Ability; tiles: Tile[]; tile?: Tile };
/** A number or a word that goes up from a unit. */
type Rising = {
  from: Vec3;
  /** How far to the side of there it goes up, as the display has it. */
  aside: number;
  age: number;
  at: [number, number];
  alpha: number;
  grow: number;
  /** A blow on an enemy, and one on the party. */
  dealt: string;
  taken: string;
  heal: string;
  /** Whether it struck a weakness. */
  weak: boolean;
  word: string;
};

const blue = [0.04, 0.3, 1, 0.62] as const;
const red = [0.95, 0.06, 0.1, 0.58] as const;
const gold = [1, 0.85, 0.35, 0.62] as const;
const white = [1, 1, 1, 0.95] as const;
const amber = [1, 0.36, 0.02, 0.74] as const;
const crimson = [1, 0.03, 0.12, 0.78] as const;
const green = [0.1, 0.85, 0.35, 0.62] as const;
const pale = [0.3, 0.6, 1, 0.34] as const;
/** How far from a unit the arrows around it stand. */
const beside = 104;
const risesFor = 58;
/** How far over a unit's head its life stands. */
const overhead = 22;
/** The updates the field is drawn for under the loading screen before that lifts. */
const settles = 20;
/** How dark the scenery goes around one who uses a great ability. Those who fight keep their light. */
const dim = 0.7;
/** The same while a unit is turned to face a way. */
const turns = 0.45;

/** The page of the battle sheet a unit's life is drawn from: red once there is little left. */
const lifeSheet = ({ hp, maxHp }: Fighter) => (hp <= maxHp * 0.3 ? 52 : 44);

/** The battlefield: whose turn it is, where they may go, and taking them there. */
export class Field extends Script {
  static label = "Battlefield";
  static target = "scene" as const;
  static single = true;

  #map!: FieldMap;
  #level?: Level;
  /** The units as the battle begins. */
  #starts: Unit[] = [];
  /** The orb of the one that bears one, and whether it has been struck as it asks since the party's last turn. */
  #orb?: { bearer: Unit; count: number; met: boolean };
  #camera!: FieldCamera;
  #units: Unit[] = [];
  #active?: Unit;
  #inspected?: Unit;
  #hovered?: Tile;
  #reach: Reached[] = [];
  #player!: ActionPlayer;
  #director!: Director;
  #sound!: Soundscape;
  /** The name of the ability being used, and whose it is. */
  #plate?: { name: string; skills: Skillset };
  /** What is being aimed, where it may be, and where it has been. */
  #aim?: Aim;
  #canAct = false;
  /** How the battle has ended, and the showing of it. */
  #result?: "Victory" | "Defeat";
  #ending = new Ending();
  /** The update the camera is back over the board at. */
  #returned = 0;
  /** The moment of an ability at which the scenery is lit again. */
  #lifts = Infinity;
  #menu = new Menu();
  /** Whether the abilities are open. */
  #book = false;
  #strip = new TurnStrip();
  /** The turns there have been, and how many of them the strip has moved on for. */
  #turns = 0;
  #stripped = 0;
  #icons: Icon[] = [];
  #watched?: { at: Vec3; close: number };
  #rising: Rising[] = [];
  #hint = "";
  #commands = false;
  #canUndo = false;
  /** While a unit is being turned: the way it would face, and where the pointer last was. */
  #facing?: { way: Direction; pointer: [number, number] };
  #answer?: (command: Command) => void;
  #waits: { updates: number; done: () => void }[] = [];
  #dragging = false;
  #ready = false;
  #updates = 0;

  onStart() {
    const field = fieldOf(this.runtime);
    if (!field.map) throw new Error(`${this.scene.data.name} has no map.`);
    this.#map = field.map;
    this.#level = levelOf(this.scene.data.id);
    progress.heading = this.scene.data.id;
    const canvas = this.#viewport;
    this.#sound = new Soundscape(this.game.audio, canvas.ownerDocument.defaultView!, this.signal);
    // The music is already heard over the loading screen.
    this.#sound.play("battle");
    this.#camera = new FieldCamera(this.scene.find("Camera")!, () => canvas.getBoundingClientRect());
    for (const entity of this.scene.entities) {
      const unit = entity.getComponent("unit");
      if (!unit) continue;
      const { type: _, hp, mp, ...rest } = unit;
      const gauge: Gauge = { at: [0, 0], share: 1, sheet: 44, shown: false, until: 0, blows: 0 };
      const view = new UnitView(entity, this.#map, unit.gait, unit.size, unit.team === "enemy");
      view.place(this.#map.at(unit.x, unit.z)!, unit.facing);
      view.onStep = (at, landing) => {
        const { board } = field;
        const ground = this.#underfoot(at);
        if (board) board.life.stir(ground, at, landing, board.time);
        this.#sound.step(
          this.#units.find((each) => each.view === view)!,
          ground === "water",
          landing,
        );
      };
      view.onGone = () => this.#player.smoke(view);
      const life = { hp, mp, maxHp: hp, maxMp: mp, statuses: {}, since: {} };
      const more = { flying: unit.trait === "flying", boost: 1, fuse: 0, ex: 0, filled: 0, wraths: 0, downAt: 0 };
      this.#units.push({ ...rest, ...life, ...more, id: entity.id, name: entity.name, ct: 0, view, gauge });
    }
    const starts = (this.#starts = this.#units.map((unit) => ({ ...unit })));
    const bearer = this.#units.find(({ trait }) => trait === "orb");
    if (bearer && this.#level?.orb) this.#orb = { bearer, count: this.#level.orb, met: false };
    this.#player = new ActionPlayer(field.scene);
    field.rings = this.#player.rings;
    this.#director = new Director(this.#camera, this.#map, () => this.#living.map(({ view }) => view));
    this.game.loading.track(
      this.runtime
        .readyScene()
        .then(() =>
          Promise.all([
            this.#player.prepare(),
            this.#sound.prepare(),
            ...this.#units.map(({ view, skills }) =>
              view.ready(
                field.scene,
                skillsets[skills].map(({ id }) => shows[id]),
              ),
            ),
          ]),
        )
        .then(() => (this.#ready = true)),
    );
    // What is drawn first is slow to come: the loading screen stays until it has been.
    this.game.loading.gate(() => ({ ready: this.#updates >= settles && !this.game.find<() => boolean>("title")?.() }));
    this.#bindInterface();
    this.#debugs();
    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        if (this.#menu.over(...this.#corner(event.offsetX, event.offsetY)))
          return this.#menu.scroll(Math.sign(event.deltaY) * 80);
        this.#camera.zoom(Math.exp(event.deltaY * 0.001));
      },
      { passive: false, signal: this.signal },
    );
    // A battle that fails is told of, as a script's own hooks are.
    this.#battles(starts).catch((error) => {
      if (!this.signal.aborted) this.game.reportError(error);
    });
  }

  onUpdate() {
    this.#sound.update();
    if (!this.#ready) return;
    // Keys reach the game while its canvas has the focus, which it can only take once it is shown.
    const page = this.#viewport.ownerDocument;
    if (page.activeElement === page.body) this.#viewport.focus({ preventScroll: true });
    const { pressed, pointer } = this.runtime.input;
    if (this.game.input.enabled()) {
      if (pressed.has("KeyQ")) this.#camera.turn(-1);
      if (pressed.has("KeyE")) this.#camera.turn(1);
      if (pressed.has("KeyR")) this.#camera.raise(1);
      if (pressed.has("KeyF")) this.#camera.raise(-1);
      if (pressed.has("KeyM")) this.#sound.mute();
      const keyed = this.#menu.choices.find(({ key }) => pressed.has(`Key${key}`));
      if (keyed) this.#choose(keyed);
      if (this.#facing) this.#steer(pressed);
      for (const [key, way] of [
        ["ArrowDown", 1],
        ["ArrowUp", -1],
      ] as const)
        if (pressed.has(key) && this.#menu.choices.length && !this.#facing) {
          this.#menu.step(way);
          this.#sound.tap("look");
        }
      if (pressed.has("Space") || pressed.has("Enter")) {
        if (this.#menu.lit) this.#choose(this.#menu.lit);
        else if (this.#canSettle) this.#give({ kind: "yes" });
      }
      if (this.#canGoBack && (pressed.has("Escape") || pressed.has("Backspace"))) this.#give({ kind: "no" });
    }
    if (this.#dragging && pointer.buttons === 0) {
      this.#dragging = false;
      this.#camera.settle();
    }
    for (const unit of this.#units) unit.view.update();
    this.#player.update();
    const acts = this.#active && this.#active.hp > 0 && !this.#watched && this.#updates > this.#returned;
    this.#player.mark(acts ? this.#active!.view : undefined);
    if (this.#player.clock >= this.#lifts) fieldOf(this.runtime).dusk = 0;
    if (this.#director.on) this.#director.update(this.#player.clock);
    const { board } = fieldOf(this.runtime);
    if (board) board.life.grounded = this.#director.on;
    if (this.#watched) this.#camera.watch(this.#watched.at, this.#watched.close);
    else if (this.#facing && this.#active) this.#camera.watch(this.#active.view.position, 0.7);
    else if (this.#active) this.#camera.follow(this.#active.view.position);
    this.#camera.update();
    this.#player.face(this.#camera.yaw);
    this.#hovered = pointer.inside && !this.#dragging ? this.#under(pointer.x, pointer.y) : undefined;
    this.#touch();
    this.#light();
    this.#overheads();
    this.#line();
    this.#listed();
    this.#ending.update(!!this.#result && this.game.interface.isSettled(this.#result.toLowerCase()));
    if (!this.#ending.speaks) for (const words of ["victory", "defeat"]) this.game.interface.close(words);
    this.#waits = this.#waits.filter((wait) => {
      if (--wait.updates > 0) return true;
      wait.done();
      return false;
    });
  }

  /** One battle after another, each from where the units started. */
  async #battles(starts: readonly Unit[]) {
    do await this.#pause(1);
    while (this.game.loading.active);
    while (!this.signal.aborted) {
      this.#sound.play("battle");
      this.#speaks("starts");
      const result = await this.#battle();
      this.#active = undefined;
      this.#result = result;
      this.#hint = "";
      await this.#end(result);
      if (result === "Victory" && this.#level) {
        // The battle after this one, or the first again once the last is won. It is where the game next starts.
        const next = levelAfter(this.#level.id) ?? levels[0];
        reach(this.game.storage, next.id);
        this.game.loadScene(next.id);
        return;
      }
      this.#result = undefined;
      if (this.#orb) Object.assign(this.#orb, { count: this.#level?.orb, met: false });
      this.#turns = this.#stripped = 0;
      this.#strip = new TurnStrip();
      this.#units.forEach((unit, index) => {
        Object.assign(unit, starts[index], { statuses: {}, since: {} });
        unit.view.rise();
        unit.view.place(this.#map.at(unit.x, unit.z)!, unit.facing);
      });
    }
  }

  /** Shows how it ended, until another battle is asked for. */
  async #end(result: "Victory" | "Defeat") {
    const words = result.toLowerCase();
    const party = this.#units.filter(({ team }) => team === "party");
    this.#ending.start(
      result,
      this.#turns,
      party.map(({ hp }) => hp > 0),
    );
    this.game.interface.open(words);
    this.#sound.play(result === "Victory" ? "victory" : "defeat");
    if (result === "Victory") this.#speaks("wins");
    for (;;) {
      const { kind } = await this.#ask();
      // While the words are up, anything pressed brings the window.
      if (this.#ending.speaks) this.#ending.skip();
      else if (kind === "yes" && this.#ending.asks) break;
    }
    this.#sound.tap("yes");
    this.#ending.leave();
  }

  /** What those who make the game may do to a battle, from Editor's Debug tab or a play session. */
  #debugs() {
    const { debug } = this.game;
    const ends = (side: Unit["team"]) => () => {
      if (!this.#choosing || this.#aim) return "Wait for a turn of the party's, with nothing aimed.";
      for (const unit of this.#living.filter(({ team }) => team === side)) {
        unit.hp = 0;
        unit.view.fall();
      }
      this.#give({ kind: "no" });
      return `The ${side} has fallen.`;
    };
    debug.command("Win the battle", ends("enemy"), { description: "Fells every enemy." });
    debug.command("Lose the battle", ends("party"), { description: "Fells the party." });
    debug.command(
      "Hurt enemies",
      (share = 0.5, named = "") => {
        const by = this.#active;
        if (!by || !this.#choosing || this.#aim) return "Wait for a turn of the party's, with nothing aimed.";
        const hurt = this.#living.filter(({ team, name }) => team === "enemy" && name.includes(named));
        for (const unit of hurt) {
          this.#hurt(unit, Math.ceil(unit.maxHp * share), false);
          this.#strike(unit, false);
          void this.#strikesBack(unit, by);
        }
        return hurt.map(({ name, hp }) => `${name} ${hp}`).join(", ");
      },
      { description: "Takes a share of their HP from the enemies whose names hold a text, as a blow of whoever's turn it is." },
    );
    debug.command(
      "Settle",
      () => {
        if (!this.#commands || this.#aim) return "Wait for a turn of the party's, with nothing aimed.";
        this.#give({ kind: "yes" });
        return this.#facing ? "Faces as it stands." : "Waits.";
      },
      { description: "Answers yes for whoever's turn it is: waits, and then keeps the way it faces." },
    );
    debug.command(
      "Go to battle",
      (number = 1) => {
        const level = levels[number - 1];
        if (!level) return `There are ${levels.length} battles.`;
        reach(this.game.storage, level.id);
        this.game.loadScene(level.id);
        return level.name;
      },
      { description: "Goes to a battle by its number, and keeps it as where the game starts." },
    );
    debug.watch("battle", () => `${levels.indexOf(this.#level!) + 1}: ${this.#level?.name}`);
    debug.watch("turn", () => `${this.#turns}: ${this.#active?.name ?? ""}. ${this.#hint}`);
    debug.watch("result", () => this.#result ?? "");
    debug.watch("again", () => (this.#ending.asks ? "asks" : ""));
    debug.watch("orb", () => this.#orb?.count ?? "");
    debug.watch("party", () =>
      this.#units.filter(({ team }) => team === "party").map(({ name, hp, ex, boost }) => `${name} ${hp} EX ${ex} x${boost}`).join(", "),
    );
    debug.watch("enemies", () =>
      this.#units.filter(({ team }) => team === "enemy").map(({ name, hp, fuse }) => `${name} ${hp}${fuse ? ` fuse ${fuse}` : ""}`).join(", "),
    );
  }

  /** One of the party that still stands says something. */
  #speaks(kind: "starts" | "wins") {
    const party = this.#living.filter(({ team }) => team === "party");
    this.#sound.speaks(party[Math.floor(Math.random() * party.length)], kind);
  }

  #stands = (side: Unit["team"]) => this.#living.some(({ team }) => team === side);

  /** Turns, until one side has fallen. */
  async #battle(): Promise<"Victory" | "Defeat"> {
    while (this.#stands("enemy") && this.#stands("party")) {
      const unit = nextTurn(this.#living);
      this.#active = unit;
      this.#turns++;
      unit.mp = Math.min(unit.maxMp, unit.mp + mpGain);
      this.#inspected = undefined;
      await this.#comeBack();
      const did =
        (await this.#suffer(unit)) || (await this.#numb(unit)) || (await this.#goesOff(unit))
          ? { moved: false, acted: false }
          : unit.team === "party"
            ? await this.#playerTurn(unit)
            : await this.#enemyTurn(unit);
      wearOff(unit);
      unit.ct -= turnCost(did.moved, did.acted);
      if (unit.team === "party") await this.#orbTurns();
    }
    return this.#stands("party") ? "Victory" : "Defeat";
  }

  /** A lit fuse burns down by a turn. Answers true where its bearer goes off, which fells it. */
  async #goesOff(unit: Unit): Promise<boolean> {
    if (!unit.fuse) return false;
    await this.#pause(30);
    if (--unit.fuse) {
      this.#rise(unit, { word: `Fuse ${unit.fuse}` });
      await this.#pause(36);
      return false;
    }
    await this.#use(unit, blast, this.#map.at(unit.x, unit.z)!);
    unit.hp = 0;
    unit.downAt = this.#turns;
    this.#strike(unit, true);
    await this.#pause(110);
    return true;
  }

  /** Those that come back do, a while after they fell, for as long as one that does not still stands. */
  async #comeBack() {
    if (!this.#living.some(({ team, trait }) => team === "enemy" && trait !== "returning")) return;
    for (const unit of this.#units) {
      if (unit.trait !== "returning" || unit.hp > 0 || this.#turns - unit.downAt < returnsAfter) continue;
      const { x, z, facing } = this.#starts.find(({ id }) => id === unit.id)!;
      const home = { x, z, size: unit.size };
      if (this.#living.some((other) => places(home).some((place) => covers(other, place)))) continue;
      Object.assign(unit, { x, z, facing, hp: Math.ceil(unit.maxHp / 2), ct: 0, statuses: {}, since: {} });
      unit.view.rise();
      unit.view.place(this.#map.at(x, z)!, facing);
      this.#rise(unit, { word: "Returns" });
      await this.#pause(50);
    }
  }

  /** The orb after a turn of the party's. At nothing its bearer rages, and the orb is as it began. */
  async #orbTurns() {
    const orb = this.#orb;
    if (!orb || orb.bearer.hp <= 0 || !this.#stands("party")) return;
    orb.count = Math.max(0, orbAfter(orb.count, orb.met));
    orb.met = false;
    const { bearer } = orb;
    this.#rise(bearer, { word: `Orb ${orb.count}` });
    await this.#pause(40);
    if (orb.count) return;
    bearer.statuses = { ...bearer.statuses, shout: 3, haste: 3 };
    bearer.since.shout = bearer.since.haste = this.#updates;
    bearer.ct = Math.max(bearer.ct, fullCharge);
    orb.count = this.#level?.orb ?? 0;
    this.#rise(bearer, { word: "Rage" });
    this.#sound.effect(suffering("malison"));
    await this.#pause(56);
  }

  /** Fills a unit's EX gauge. A full one makes its next blows count for more. */
  #fill(unit: Unit, by: number) {
    if (!this.#level?.ex || unit.team !== "party" || unit.boost > 1 || unit.hp <= 0) return;
    unit.ex = Math.min(exFull, unit.ex + by);
    if (unit.ex < exFull) return;
    const burst = !!this.#level.burst && !unit.filled++;
    unit.boost = burst ? exBoost.burst : exBoost.ex;
    this.#rise(unit, { word: burst ? "Burst ready" : "EX ready" }, 46);
  }

  /** One that strikes back does, at whoever took it past a half or a fifth of its HP. */
  async #strikesBack(unit: Unit, at: Unit) {
    if (unit.trait !== "wrathful" || unit.hp <= 0) return;
    const passed = wrathsPassed(unit.hp, unit.maxHp);
    if (passed <= unit.wraths) return;
    unit.wraths = passed;
    this.#rise(unit, { word: "Wrath" });
    await this.#pause(50);
    // Its hardest blow that reaches. Where none does, its turns come sooner.
    const blows = skillsets[unit.skills].filter(({ power }) => power).sort((a, b) => b.power! - a.power!);
    const reaches = (ability: Ability) => aimable(this.#map, unit, ability).find((tile) => covers(at, tile));
    const ability = at.hp > 0 && at.team !== unit.team ? blows.find(reaches) : undefined;
    if (ability) return this.#use(unit, ability, reaches(ability)!, true);
    unit.statuses = { ...unit.statuses, haste: 3 };
    unit.since.haste = this.#updates;
    this.#rise(unit, { word: statusNames.haste });
    await this.#pause(40);
  }

  /** What poison does as a turn begins. Answers true where the unit falls to it. */
  async #suffer(unit: Unit): Promise<boolean> {
    const taken = poisonDamage(unit);
    if (!taken) return false;
    await this.#pause(40);
    this.#hurt(unit, taken, false);
    this.#sound.effect(suffering("poison"));
    this.#strike(unit, false);
    await this.#pause(unit.hp > 0 ? 44 : 130);
    return unit.hp <= 0;
  }

  /** Whether the unit is paralysed, which takes its turn from it. */
  async #numb(unit: Unit): Promise<boolean> {
    if (!unit.statuses.paralyze) return false;
    await this.#pause(40);
    this.#rise(unit, { word: statusNames.paralyze });
    this.#sound.effect(suffering("paralyze"));
    unit.view.flinch(false);
    await this.#pause(60);
    return true;
  }

  async #playerTurn(unit: Unit): Promise<{ moved: boolean; acted: boolean }> {
    const start = { x: unit.x, z: unit.z, facing: unit.facing };
    const skills = skillsets[unit.skills];
    let [moved, acted, settled] = [false, false, false];
    try {
      for (;;) {
        this.#commands = true;
        this.#canAct = !acted && skills.length > 0;
        this.#canUndo = (moved && !settled) || this.#book;
        this.#reach = moved ? [] : destinations(this.#map, unit, this.#others(unit));
        this.#hint = !moved
          ? `Choose where ${unit.name} moves${this.#canAct ? ", or what to do" : ""}`
          : this.#canAct
            ? "Choose what to do, or wait here"
            : "Undo the move, or wait here";
        const command = await this.#ask();
        // A battle that was ended from outside is over.
        if (!this.#stands("enemy") || unit.hp <= 0) return { moved, acted };
        if (command.kind === "book") {
          this.#sound.tap("yes");
          this.#book = true;
        } else if (command.kind === "no") {
          if (this.#canUndo) this.#sound.tap("no");
          if (this.#book) {
            this.#book = false;
            continue;
          }
          if (!moved || settled) continue;
          Object.assign(unit, start);
          unit.view.place(this.#map.at(start.x, start.z)!, start.facing);
          moved = false;
        } else if (command.kind === "ability") {
          if (!this.#canUse(command.ability)) continue;
          this.#sound.tap("yes");
          if (!(await this.#takeAim(unit, command.ability))) continue;
          this.#book = false;
          acted = settled = true;
          // It may have been struck back at.
          if (!this.#stands("enemy") || unit.hp <= 0) return { moved, acted };
          if (moved) {
            this.#commands = true;
            await this.#chooseFacing(unit, true);
            return { moved, acted };
          }
        } else if (command.kind === "yes") {
          this.#sound.tap("yes");
          this.#book = false;
          if (await this.#chooseFacing(unit)) return { moved, acted };
        } else if (command.kind === "look") {
          this.#look(command.unit);
        } else {
          const reached = this.#reach.find(({ tile }) => tile === command.tile);
          if (reached) {
            this.#sound.tap("yes");
            this.#commands = this.#canUndo = this.#book = false;
            this.#inspected = undefined;
            this.#hint = "";
            await this.#go(unit, reached);
            moved = true;
            if (acted) {
              this.#commands = true;
              await this.#chooseFacing(unit, true);
              return { moved, acted };
            }
          } else {
            this.#look(this.#unitOn(command.tile));
          }
        }
      }
    } finally {
      this.#commands = this.#canUndo = this.#canAct = this.#book = false;
      this.#hint = "";
      this.#reach = [];
    }
  }

  /** Shows a unit and where it can go, or puts it away again. */
  #look(unit?: Unit) {
    const before = this.#inspected;
    this.#inspected = unit === this.#active || unit === before ? undefined : unit;
    if (this.#inspected !== before) this.#sound.tap("look");
  }

  /** Has the player choose whom an ability is used on, and uses it. Answers false where they think again. */
  async #takeAim(unit: Unit, ability: Ability): Promise<boolean> {
    const aimless = ability.range === undefined;
    const own = this.#map.at(unit.x, unit.z)!;
    const aim: Aim = { ability, tiles: aimable(this.#map, unit, ability) };
    if (aimless) aim.tile = own;
    this.#reach = [];
    this.#inspected = undefined;
    this.#aim = aim;
    this.#canUndo = true;
    const near = aim.tiles.some((tile) => struck(unit, ability, tile, this.#units).length);
    try {
      for (;;) {
        this.#hint = aim.tile
          ? "Tap again, or confirm"
          : near
            ? `${ability.name}: choose a target`
            : `${ability.name}: no foe is in range`;
        const command = await this.#ask();
        if (command.kind === "no") {
          this.#sound.tap("no");
          if (aimless || !aim.tile) return false;
          aim.tile = undefined;
        } else if (command.kind === "yes" || (command.kind === "tile" && command.tile === aim.tile)) {
          if (!aim.tile) continue;
          this.#sound.tap("yes");
          this.#aim = undefined;
          this.#commands = this.#canUndo = this.#canAct = false;
          this.#hint = "";
          await this.#use(unit, ability, aim.tile);
          return true;
        } else if (command.kind === "tile" && !aimless) {
          const { tile } = command;
          const before = aim.tile;
          aim.tile = aim.tiles.includes(tile) && struck(unit, ability, tile, this.#units).length ? tile : undefined;
          if (aim.tile !== before) this.#sound.tap("look");
        }
      }
    } finally {
      this.#aim = undefined;
    }
  }

  /** Uses an ability on a tile: shows it, and takes what it does as each blow lands. `free` costs no MP. */
  async #use(unit: Unit, ability: Ability, tile: Tile, free = false) {
    const show = shows[ability.id];
    const targets = struck(unit, ability, tile, this.#units);
    // Each target's blows, and what each of them takes.
    const blows = targets.map((target, place) => {
      const landing = show.hits.flatMap((hit, index) => (hit.alone && place ? [] : [index]));
      const total = damage(this.#map, unit, ability, target, place === 0);
      const taken = shareOut(
        total,
        landing.map((index) => show.hits[index].weight),
      );
      const dealt = Math.min(total, target.hp);
      return { target, dealt, last: landing.at(-1), taken: new Map(landing.map((index, at) => [index, taken[at]])) };
    });
    const leaves = left(unit, ability);
    const aimed = ability.range !== undefined;
    const at = [...(aimed && targets.length ? targets[0].view : unit.view).position] as Vec3;
    if (aimed) this.#turn(unit, toward(unit, tile), at);
    this.#watched = {
      at: unit.view.position.map((value, axis) => (value + at[axis]) / 2) as Vec3,
      close: show.close ?? 0.78,
    };
    fieldOf(this.runtime).dusk = show.dims ? dim : 0;
    this.#lifts = Math.min(show.shots?.find(({ on }) => on === "struck")?.at ?? Infinity, show.hits[0].at);
    this.#plate = { name: ability.name, skills: unit.skills };
    if (show.shots) {
      fieldOf(this.runtime).pull = closePull;
      const [x, , z] = unit.view.position;
      const yaw = aimed ? (Math.atan2(at[0] - x, at[2] - z) * 180) / Math.PI : facingYaw(unit.facing);
      this.#director.begin(
        show.shots,
        unit.view,
        yaw,
        targets.map(({ view }) => view),
      );
    }
    const lead = show.lead ?? (show.shots ? 34 : 26);
    this.#sound.act(ability.id, unit, lead);
    await this.#pause(lead);
    if (!free) unit.mp -= ability.mp;
    await this.#player.play(
      show,
      unit.view,
      at,
      targets.map(({ view }) => view),
      (place, hit) => {
        const { target, last, taken } = blows[place];
        const loss = taken.get(hit) ?? 0;
        if (loss) {
          const weak = !!ability.element && ability.element === target.weak;
          // An orb asks for a blow that is not from the front, or one on a weakness.
          if (this.#orb?.bearer === target && unit.team === "party" && (weak || sideStruck(unit, target) !== "front"))
            this.#orb.met = true;
          this.#hurt(target, loss, true, weak);
          this.#sound.blow(ability.id, unit, hit, show.hits.length);
          if (hit === last) this.#strike(target, true);
          else {
            target.view.flinch(false);
            this.#sound.hurt(target, false);
          }
        }
        if (hit !== last || target.hp <= 0) return;
        target.ct -= ability.delay ?? 0;
        if (!leaves) return;
        // The turn it is used in is not one of those it lasts.
        target.statuses = { ...target.statuses, [leaves.status]: leaves.turns + (target === unit ? 1 : 0) };
        target.since[leaves.status] = this.#updates;
        if (target.team !== unit.team) {
          this.#player.afflict(target.view);
          this.#sound.effect(suffering(leaves.status));
        }
        if (loss || (target === unit && !ability.own))
          this.#rise(target, { word: statusNames[leaves.status] }, loss ? 40 : 0);
      },
    );
    this.#sound.acted(unit);
    fieldOf(this.runtime).dusk = 0;
    this.#lifts = Infinity;
    this.#plate = undefined;
    const drained = Math.round((ability.drains ?? 0) * blows.reduce((sum, { dealt }) => sum + dealt, 0));
    if (drained) {
      unit.hp = Math.min(unit.maxHp, unit.hp + drained);
      unit.gauge.until = this.#updates + 100;
      this.#rise(unit, { heal: `${drained}` });
      this.#sound.effect(recovers);
      await this.#pause(30);
    }
    await this.#pause(blows.some(({ target }) => target.hp <= 0) ? 90 : 26);
    this.#watched = undefined;
    if (this.#director.on) {
      this.#director.end();
      this.#returned = this.#updates + 26;
      fieldOf(this.runtime).pull = boardPull;
      await this.#pause(30);
    }
    // It ends turned the way the board's directions go.
    unit.view.face(unit.facing);
    if (unit.boost > 1 || this.#level?.ex) {
      const { spent } = exAfter(unit.ex, unit.boost > 1, !!ability.power && targets.length > 0);
      if (spent) Object.assign(unit, { ex: 0, boost: 1 });
      else this.#fill(unit, exGains.acts);
    }
    for (const { target } of blows) await this.#strikesBack(target, unit);
  }

  /** A unit takes what may fell it: it reels, or falls. */
  #strike(unit: Unit, hard: boolean) {
    if (unit.hp > 0) {
      unit.view.flinch(hard);
      this.#sound.hurt(unit, hard);
    } else {
      unit.view.fall();
      this.#sound.falls(unit);
    }
  }

  #hurt(unit: Unit, loss: number, blow: boolean, weak = false) {
    unit.hp = Math.max(0, unit.hp - loss);
    unit.gauge.until = this.#updates + 100;
    if (!unit.hp) unit.downAt = this.#turns;
    else if (unit.trait === "volatile" && !unit.fuse) {
      unit.fuse = fuseTurns;
      this.#rise(unit, { word: "Fuse lit" }, 34);
    }
    this.#fill(unit, exGains.hurt);
    this.#rise(unit, { [unit.team === "party" ? "taken" : "dealt"]: `${loss}`, weak }, 0, blow);
  }

  /** Sends a number or a word up from a unit, after a while. */
  #rise({ view, gauge }: Unit, says: Partial<Rising>, after = 0, scatter = false) {
    // Blows that land on one another stand apart.
    const aside = scatter ? ((gauge.blows++ % 3) - 1) * 46 : 0;
    const [x, y, z] = view.position;
    this.#rising.push({
      from: [x, y + view.height + overhead, z],
      aside,
      age: -after,
      at: [0, 0],
      alpha: 0,
      grow: 1,
      ...{ dealt: "", taken: "", heal: "", word: "", weak: false },
      ...says,
    });
  }

  /** Sets what stands over the heads of units where they are seen now. */
  #overheads() {
    const seen = this.#seen;
    this.#rising = this.#rising.filter((each) => ++each.age < risesFor);
    for (const each of this.#rising) {
      const t = Math.max(0, each.age / risesFor);
      const [x, y] = seen(each.from, 14 + 46 * (1 - (1 - t) ** 3));
      each.at = [x + each.aside, y];
      each.alpha = each.age < 0 ? 0 : Math.min(1, (1 - t) * 3.4);
      each.grow = 1 + 0.7 * Math.max(0, 1 - each.age / 8);
    }
    for (const unit of this.#units) {
      const { gauge, view, hp, maxHp } = unit;
      const [x, y, z] = view.position;
      gauge.at = seen([x, y + view.height + overhead, z]);
      gauge.share = hp / maxHp;
      gauge.sheet = lifeSheet(unit);
      gauge.shown = gauge.until > this.#updates && !this.#result && !this.#aim;
    }
    // What lasts on a unit stands over its head, and over its life where that is shown.
    this.#icons = this.#living.flatMap(({ statuses, since, gauge }) => {
      const borne = Object.entries(statuses) as [Status, number][];
      const [x, y] = gauge.at;
      return borne.map(([status, turns], index) =>
        iconAt(status, turns, index, borne.length, [x, y - 14], this.#updates - (since[status] ?? -Infinity)),
      );
    });
  }

  /** How many of the display's points one of the interface's is. */
  get #scale() {
    const { width, height } = this.#viewport.getBoundingClientRect();
    return Math.min(width / 1280, height / 720);
  }
  /** Where the interface has a point of the field, or so far over it. */
  #seen = (point: Vec3, up = 0): [number, number] => {
    const [x, y] = this.#camera.seen(point);
    return [x / this.#scale, y / this.#scale - up];
  };
  /** Moves the order of turns on. */
  #line() {
    const unit = this.#active;
    if (!unit || unit.hp <= 0) return;
    this.#strip.set(forecast(this.#living, unit.id, 9), this.#turns !== this.#stripped);
    this.#stripped = this.#turns;
    this.#strip.update();
  }
  /** What the unit whose turn it is can do. */
  get #skills() {
    return this.#active?.team === "party" ? skillsets[this.#active.skills] : [];
  }
  /** Whether the player may choose what to do now. */
  get #choosing() {
    return this.#commands && !this.#facing;
  }
  #canUse = (ability: Ability) => this.#canAct && ability.mp <= (this.#active?.mp ?? 0);
  /** A point of the display as the interface has it from the corner at the right of its foot: left, and up. */
  #corner(x: number, y: number): [number, number] {
    const { width, height } = this.#viewport.getBoundingClientRect();
    return [(width - x) / this.#scale, (height - y) / this.#scale];
  }
  /** Gives the menu what may be chosen now, and lights what is under the pointer. */
  #listed() {
    const unit = this.#active;
    const choices: Choice[] = [];
    const skills: Skill[] = [];
    let kind = "";
    const back: Choice = { name: "Back", can: true, does: "no", colour: "orange", key: "B" };
    if (unit && this.#commands && !this.#result) {
      kind = this.#aim ? "aim" : this.#facing ? "facing" : this.#book ? "book" : "turn";
      if (kind === "aim")
        choices.push({ name: "Confirm", can: this.#canSettle, does: "yes", colour: "green", key: "A" }, back);
      else if (kind === "facing") {
        // The way is chosen on the field itself.
        if (this.#canUndo) choices.push(back);
      } else if (kind === "book") {
        skills.push(...this.#skills.slice(1).map((ability) => ({ ability, can: this.#canUse(ability) })));
        choices.push(back);
      } else {
        const can = this.#canAct;
        const some = can && this.#skills.length > 1;
        choices.push({ name: "Attack", can, does: "attack", colour: "blue", key: "A" });
        choices.push({ name: "Abilities", can: some, does: "abilities", colour: "blue", key: "X" });
        if (this.#canUndo) choices.push({ name: "Undo Move", can: true, does: "undo", colour: "orange", key: "Y" });
        choices.push({ name: "Wait", can: true, does: "yes", colour: "blue", key: "B" });
        // Once it has acted another row is lit.
        if (!can) kind += "-acted";
      }
      kind += unit.id;
    }
    this.#menu.raised = !!this.#aim;
    this.#menu.set(kind, choices, skills);
    const { pointer } = this.runtime.input;
    if (pointer.inside) this.#menu.point(...this.#corner(pointer.x, pointer.y));
    this.#menu.update();
  }
  /** Does what a row says. */
  #choose(row?: Choice | Skill) {
    if (!row?.can) return;
    if ("ability" in row) this.#give({ kind: "ability", ability: row.ability });
    else if (row.does === "attack") this.#give({ kind: "ability", ability: this.#skills[0] });
    else if (row.does === "abilities") this.#give({ kind: "book" });
    else this.#give({ kind: row.does === "yes" ? "yes" : "no" });
  }

  /** Whom what is being aimed would strike now, and what each would lose. */
  #preview(): Map<Unit, number> {
    const [aim, unit, tile] = [this.#aim, this.#active, this.#aimedAt];
    if (!aim || !unit || !tile) return new Map();
    const struckNow = struck(unit, aim.ability, tile, this.#units);
    return new Map(
      struckNow.map((target, place) => [target, damage(this.#map, unit, aim.ability, target, place === 0)]),
    );
  }
  /** The tile it is aimed at: the one chosen, or that under the pointer. */
  get #aimedAt(): Tile | undefined {
    const aim = this.#aim;
    return aim && (aim.tile ?? aim.tiles.find((tile) => tile === this.#hovered));
  }

  /** Turns the unit until its facing is settled. Answers false where the player thinks again, if they still may. */
  async #chooseFacing(unit: Unit, last = false): Promise<boolean> {
    const before = unit.facing;
    this.#inspected = undefined;
    this.#reach = [];
    const { x, y } = this.runtime.input.pointer;
    this.#facing = { way: before, pointer: [x, y] };
    this.#canUndo = !last;
    this.#hint = `Tap the way ${unit.name} should face`;
    // The land goes darker around the one who turns.
    fieldOf(this.runtime).dusk = turns;
    try {
      for (;;) {
        const command = await this.#ask();
        if (command.kind === "no") {
          if (last) continue;
          this.#sound.tap("no");
          this.#turn(unit, before);
          return false;
        }
        if (command.kind !== "yes" && command.kind !== "tile") continue;
        this.#sound.tap("yes");
        const taps = command.kind === "tile" && !covers(unit, command.tile);
        this.#turn(unit, taps ? toward(unit, command.tile) : this.#facing.way);
        this.#facing = undefined;
        this.#commands = this.#canUndo = false;
        await this.#pause(16);
        return true;
      }
    } finally {
      this.#facing = undefined;
      fieldOf(this.runtime).dusk = 0;
    }
  }
  /** Points the unit that is being turned another way. It turns there at once, to show how it would stand. */
  #point(way: Direction) {
    if (!this.#facing || !this.#active || way === this.#facing.way) return;
    this.#facing.way = way;
    this.#active.view.face(way);
    this.#sound.tap("look");
  }
  /** Points it with the arrow keys, by where each way goes on the display. */
  #steer(pressed: ReadonlySet<string>) {
    // The ways lie across the corners of the display, so each key has the one that is next round from it.
    const keys = { ArrowUp: [0.3, -1], ArrowRight: [1, 0.3], ArrowDown: [-0.3, 1], ArrowLeft: [-1, -0.3] };
    const [, [across, down]] = Object.entries(keys).find(([key]) => pressed.has(key)) ?? ["", [0, 0]];
    if (!across || !this.#active) return;
    const [x, y, z] = this.#active.view.position;
    const from = this.#camera.seen([x, y, z]);
    const along = (way: Direction) => {
      const to = this.#camera.seen([x + steps[way][0] * tileSize, y, z + steps[way][1] * tileSize]);
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      return (dx * across + dy * down) / Math.hypot(dx, dy);
    };
    this.#point(directions.reduce((best, way) => (along(way) > along(best) ? way : best)));
  }

  async #enemyTurn(unit: Unit): Promise<{ moved: boolean; acted: boolean }> {
    await this.#pause(36);
    const others = this.#others(unit);
    const ways = destinations(this.#map, unit, others);
    const made = plan(this.#map, unit, skillsets[unit.skills], ways, this.#living);
    // One that can strike no one from anywhere closes in, and may see to itself there.
    const goal = made?.aim && !made.ability?.own ? made.reached : approach(this.#map, unit, others);
    if (goal) {
      this.#reach = ways;
      await this.#pause(44);
      await this.#go(unit, goal);
    }
    const { ability, aim } = made ?? {};
    const tile = ability && aim && this.#map.at(ability.own ? unit.x : aim.x, ability.own ? unit.z : aim.z);
    if (tile) {
      if (!ability.own) {
        // It shows whom it is about to strike.
        this.#aim = { ability, tiles: [], tile };
        await this.#pause(46);
        this.#aim = undefined;
      }
      await this.#use(unit, ability, tile);
    } else {
      const foes = this.#others(unit).filter(({ team }) => team !== unit.team);
      const nearest = foes.reduce((near, foe) => (distance(foe, unit) < distance(near, unit) ? foe : near), foes[0]);
      if (nearest) this.#turn(unit, toward(unit, nearest));
    }
    await this.#pause(26);
    return { moved: !!goal, acted: !!tile };
  }

  async #go(unit: Unit, reached: Reached) {
    const path = pathTo(reached);
    this.#reach = [];
    await unit.view.walk(path);
    unit.x = reached.tile.x;
    unit.z = reached.tile.z;
    if (path.length > 1) unit.facing = toward(path.at(-2)!, path.at(-1)!);
  }

  /** Turns a unit along the board, or for now to a point. */
  #turn(unit: Unit, facing: Direction, at?: Vec3) {
    unit.facing = facing;
    if (at) unit.view.lookAt(at);
    else unit.view.face(facing);
  }

  /** What a foot stirs up where it comes down. */
  #underfoot([x, , z]: Vec3): Stir {
    const { width, depth } = this.#map;
    const ground = this.#map.at(Math.floor(x / tileSize + width / 2), Math.floor(z / tileSize + depth / 2))?.ground;
    return ground === "water" || ground === "grass" ? ground : "dust";
  }

  /** Lets the field feel who stands on it: the grass lies down, and water rings around their legs. */
  #touch() {
    const { board } = fieldOf(this.runtime);
    if (!board) return;
    board.feet = this.#living.map(({ view }) => view.position);
    if (++this.#updates % 48) return;
    for (const { view } of this.#living)
      if (!view.walking && this.#underfoot(view.position) === "water") board.life.ring(view.position, board.time);
  }

  /** Lights the board: where the unit may go, the way to the tile under the pointer, and that tile. */
  #light() {
    const { board } = fieldOf(this.runtime);
    const unit = this.#active;
    if (!board) return;
    board.edged = !!unit && !this.#aim && (this.#reach.length > 0 || !!this.#inspected);
    if (!unit) {
      board.marks = board.arrows = [];
      return;
    }
    const marks: Mark[] = [];
    const inspected = this.#inspected;
    const aim = this.#aim;
    if (aim) {
      const hit = [...this.#preview().keys()];
      const party = aim.ability.range === undefined;
      const tiles = new Set([...aim.tiles, ...hit.flatMap(this.#tilesOf)]);
      const on = this.#aimedAt;
      const { spread } = aim.ability;
      const round =
        on && hit.length && spread ? this.#map.tiles.filter((tile) => distance(tile, on) <= spread.tiles) : [];
      for (const tile of round) if (!tile.blocked) tiles.add(tile);
      for (const tile of tiles) {
        const taken = hit.some((unit) => covers(unit, tile));
        marks.push({ tile, colour: party ? green : taken ? crimson : round.includes(tile) ? red : amber });
      }
      if (aim.tile && !party) marks.push({ tile: aim.tile, colour: white, style: "ring" });
    } else if (inspected) {
      const colour = inspected.team === "party" ? blue : red;
      const ways = destinations(this.#map, inspected, this.#others(inspected));
      for (const tile of this.#spanned(inspected, ways)) marks.push({ tile, colour });
    } else {
      const goal = this.#commands && this.#reach.find(({ tile }) => tile === this.#hovered);
      const way = new Set(goal ? pathTo(goal).slice(1) : []);
      const colour = unit.team === "party" ? blue : red;
      for (const tile of this.#spanned(unit, this.#reach)) marks.push({ tile, colour: way.has(tile) ? gold : colour });
    }
    board.arrows = [];
    if (this.#facing) {
      const [px, py] = this.#facing.pointer;
      const { x: atX, y: atY } = this.runtime.input.pointer;
      // Only a pointer that moves turns the unit: the one that chose to wait is still over the menu.
      if (Math.hypot(atX - px, atY - py) > 3) {
        this.#facing.pointer = [atX, atY];
        if (this.#hovered && !covers(unit, this.#hovered)) this.#point(toward(unit, this.#hovered));
      }
      const [x, y, z] = unit.view.position;
      for (const way of directions) {
        const [sx, sz] = steps[way];
        const chosen = way === this.#facing.way;
        const next = this.#map.at(unit.x + sx, unit.z + sz);
        if (next) marks.push({ tile: next, colour: chosen ? gold : pale });
        const [ax, az] = [x + sx * beside, z + sz * beside];
        // Over the ground there, but no higher than the waist where that is a cliff.
        const over = Math.max(y, Math.min(y + 60, groundAt(this.#map, ax, az)));
        board.arrows.push({ at: [ax, over + 16, az], yaw: facingYaw(way), chosen });
      }
    } else if (this.#hovered && this.#commands) marks.push({ tile: this.#hovered, colour: white, style: "ring" });
    board.marks = marks;
  }

  /** The tiles a unit stands on. */
  #tilesOf = (unit: Unit) => places(unit).flatMap(({ x, z }) => this.#map.at(x, z) ?? []);
  /** All that a unit would stand on at any of the places it can get to. */
  #spanned = (unit: Unit, ways: readonly Reached[]) =>
    new Set(ways.flatMap(({ tile: { x, z } }) => this.#tilesOf({ ...unit, x, z })));

  #bindInterface() {
    const screen = this.game.interface;
    // The one whose turn it is stands at the left, and at the right whom it acts on or whoever is looked at.
    const other = () => {
      const [struckFirst] = this.#preview().keys();
      if (this.#aim) return struckFirst === this.#active ? undefined : struckFirst;
      const unit = this.#inspected ?? (this.#commands && this.#hovered ? this.#unitOn(this.#hovered) : undefined);
      return unit === this.#active ? undefined : unit;
    };
    // The portraits stand in the scene's interface in the order of the units that first have each.
    const portraits = [...new Set(this.#units.map(({ portrait }) => portrait))];
    const face = (unit: Unit | undefined, index: number) => !!unit && unit.portrait === portraits[index];
    const faced = (unit?: Unit) => Object.fromEntries(portraits.map((_, index) => [`face${index}`, face(unit, index)]));
    const byId = (id: string) => this.#units.find((unit) => unit.id === id)!;
    const card = (unit: Unit | undefined) => {
      if (!unit || this.#director.on || this.#result) return undefined;
      const { hp, maxHp, mp, maxMp, move, jump, speed, statuses, weak } = unit;
      const loss = this.#preview().get(unit) ?? 0;
      const cost = unit === this.#active ? (this.#aim?.ability.mp ?? 0) : 0;
      const borne = Object.entries(statuses).map(([status, turns]) => `${statusNames[status as Status]} ${turns}`);
      const after = Math.max(0, hp - loss);
      // What sets it apart, as long as there is room for it.
      const marks = [
        this.#orb?.bearer === unit && `Orb ${this.#orb.count}`,
        unit.fuse > 0 && `Fuse ${unit.fuse}`,
        ...(borne.length
          ? borne
          : [
              weak !== "none" && `Weak to ${weak}`,
              unit.resists !== "none" && `Resists ${unit.resists}`,
              { none: "", volatile: !unit.fuse && "Volatile", flying: "Flies", wrathful: "Strikes back", orb: "", returning: "Returns" }[unit.trait],
            ]),
      ].filter(Boolean);
      const gauge = unit.boost > 1 ? (unit.boost > exBoost.ex ? "Burst" : "ready") : `${unit.ex}%`;
      const ex = this.#level?.ex && unit.team === "party" ? `  EX ${gauge}` : "";
      return {
        ...faced(unit),
        party: unit.team === "party",
        enemy: unit.team === "enemy",
        name: unit.name,
        hp: loss ? `${hp} > ${after}` : `${hp}/${maxHp}`,
        share: hp / maxHp,
        left: after / maxHp,
        sheet: lifeSheet(unit),
        mp: cost ? `${mp} > ${mp - cost}` : `${mp}/${maxMp}`,
        mpShare: maxMp ? (mp - cost) / maxMp : 0,
        stats: `Move ${move}  Jump ${jump}  Speed ${speed}${ex}`,
        status: marks.join("  "),
        pulse: 0.65 + 0.35 * Math.cos(this.#updates * 0.12),
      };
    };
    screen.bind("actor", () => card(this.#active));
    screen.bind("other", () => card(other()));
    // What is being aimed would do, between the two of them.
    screen.bind("outcome", () => {
      const [aim, unit] = [this.#aim, this.#active];
      const struckNow = [...this.#preview()];
      if (!aim || !unit || !struckNow.length || this.#director.on) return undefined;
      const { ability } = aim;
      const [[target, loss]] = struckNow;
      const leaves = left(unit, ability);
      const lasting = leaves ? `${statusNames[leaves.status]}, ${leaves.turns} turns` : "";
      const more = struckNow.length - 1;
      const beside = more ? `and ${more} other${more > 1 ? "s" : ""}` : "";
      const beat = (late: number) => 0.45 + 0.55 * Math.max(0, Math.cos(this.#updates * 0.08 - late));
      return {
        name: ability.name,
        ...pictured(ability, unit.skills === "shantotto"),
        loss: loss ? `${loss}` : "",
        word: loss ? "Damage" : leaves ? `${leaves.turns} turns` : "",
        boost: loss || !leaves ? "" : statusNames[leaves.status],
        note: (loss ? [lasting, beside] : [ability.own ? "Self" : "Party"]).filter(Boolean).join("  "),
        weak: loss > 0 && !!ability.element && ability.element === target.weak,
        aimed: loss > 0,
        beat0: beat(0),
        beat1: beat(1),
      };
    });
    // Turns of the arrows: one of the sheet's points up and the other to the right.
    for (const [name, turn] of Object.entries({ rightward: 90, ahead: 0, downward: 90, leftward: 180, upward: 270 }))
      screen.bind(name, () => turn);
    screen.bind("menu", () => this.#menu.rows());
    screen.bind("menu-shown", () => this.#menu.choices.length > 0);
    screen.bind("menu-size", () => this.#menu.size("menu"));
    screen.bind("book", () => this.#menu.abilities(this.#active?.skills === "shantotto"));
    screen.bind("book-shown", () => this.#menu.skills.length > 0);
    screen.bind("menu-at", () => this.#menu.stands);
    screen.bind("command-at", () => this.#menu.heading);
    screen.bind("command-shown", () => !!this.#facing || (this.#menu.choices.length > 0 && !this.#menu.skills.length));
    screen.bind("command-name", () => (this.#facing ? "CHOOSE FACING" : "COMMAND"));
    // Beside the menu, or in its corner while the menu stands over it.
    screen.bind("other-at", () => [this.#aim ? 0 : -388, 0]);
    screen.bind("book-back", () => this.#menu.behind("book"));
    screen.bind("book-size", () => this.#menu.size("book"));
    screen.bind("book-at", () => this.#menu.at);
    screen.bind("book-rail", () => [4, this.#menu.size("book")[1]]);
    screen.bind("book-long", () => this.#menu.long);
    screen.bind("book-thumb", () => this.#menu.thumb.size);
    screen.bind("book-thumb-at", () => this.#menu.thumb.at);
    screen.on("menu-tap", (at) => this.#choose(this.#menu.tapped("menu", (at as [number, number])[1])));
    screen.on("book-tap", (at) => this.#choose(this.#menu.tapped("book", (at as [number, number])[1])));
    screen.on("book-drag", (by) => this.#menu.scroll(-(by as [number, number])[1]));
    screen.bind("gauges", () => this.#units.map(({ gauge }) => gauge));
    // Whom what is aimed would strike, with what it would leave them.
    screen.bind("targets", () => {
      const struckNow = [...this.#preview()].filter(([, loss]) => loss > 0);
      // The first of them is in the band at the foot, with all there is to say of it.
      const plates = [[0, 0], ...apart(struckNow.slice(1).map(([{ gauge }]) => gauge.at))];
      return struckNow.map(([unit, loss], index) => {
        const [x, y, z] = unit.view.position;
        const [foot, head] = [this.#seen([x, y, z]), this.#seen([x, y + unit.view.height, z])];
        const after = Math.max(0, unit.hp - loss);
        return {
          ...faced(unit),
          enemy: unit.team === "enemy",
          letter: letterOf(unit),
          plate: plates[index],
          more: index > 0,
          body: [(foot[0] + head[0]) / 2, (foot[1] + head[1]) / 2],
          grow: Math.max(0.5, (foot[1] - head[1]) / 118),
          turn: (this.#updates * 1.5) % 360,
          loss: `${loss}`,
          share: unit.hp / unit.maxHp,
          left: after / unit.maxHp,
          pulse: 0.65 + 0.35 * Math.cos(this.#updates * 0.12),
          leaves: after ? `${unit.hp} > ${after}` : "Falls",
          weak: !!this.#aim?.ability.element && this.#aim.ability.element === unit.weak,
        };
      });
    });
    screen.bind("numbers", () => this.#rising);
    screen.bind("icons", () => this.#icons);
    screen.bind("order", () =>
      this.#active
        ? this.#strip.icons.map(({ id, now }, place) => {
            const unit = byId(id);
            const alpha = this.#strip.alpha(now);
            return {
              ...faced(unit),
              id,
              at: [now, 0],
              alpha,
              enemy: unit.team === "enemy",
              letter: letterOf(unit),
              now: place === 0,
            };
          })
        : [],
    );
    screen.bind("turn", () => `${Math.min(999, this.#turns)}`);
    screen.bind("mirrored", () => [-1, 1]);
    screen.bind("shine", () => 0.2 + 0.12 * Math.cos(this.#updates * 0.1));
    screen.bind("can-rise", () => (this.#camera.canRaise(1) ? 1 : 0.35));
    screen.bind("can-sink", () => (this.#camera.canRaise(-1) ? 1 : 0.35));
    const hint = () => {
      const row = this.#menu.lit;
      const dear = !!row && "ability" in row && this.#canAct && row.ability.mp > (this.#active?.mp ?? 0);
      return dear ? "Not enough MP" : this.#hint;
    };
    screen.bind("hint", hint);
    screen.bind("hint-shown", () => hint() !== "");
    // An ability shown up close has the display to itself.
    screen.bind("field-shown", () => this.#turns > 0 && !this.#director.on && !this.#result);
    const wide = (name: string) => [...name].reduce((sum, letter) => sum + (/[ iljtfrI'1.]/.test(letter) ? 9 : 16), 0);
    const plate = (own: boolean) =>
      this.#plate && (this.#plate.skills === "shantotto") === own ? this.#plate.name : "";
    const slabs = () => Math.max(4, Math.ceil((wide(plate(false)) + 30) / 72));
    screen.bind("plate-name", () => this.#plate?.name ?? "");
    screen.bind("plate-dark", () => plate(true) !== "");
    screen.bind("plate-dark-size", () => [Math.max(378, wide(plate(true)) + 110), 54]);
    screen.bind("plate-slab", () => plate(false) !== "");
    screen.bind("plate-slabs", () => (plate(false) ? Array.from({ length: slabs() }, () => ({})) : []));
    screen.bind("plate-slabs-at", () => [slabs() * -36, 0]);
    screen.bind("plate-slab-end", () => [slabs() * 36, 0]);
    screen.bind("commands-shown", () => this.#commands);
    const ending = this.#ending;
    screen.bind("ended", () => !!ending.result);
    screen.bind("shade", () => ending.shade);
    // The movies are laid on ETERNA's stage, which is 1136 across to this one's 1280.
    screen.bind("movie-size", () => 1280 / 1136);
    screen.bind("won", () => ending.result === "Victory");
    screen.bind("lost", () => ending.result === "Defeat");
    screen.bind("result-shown", () => ending.shown);
    screen.bind("result-alpha", () => ending.alpha);
    screen.bind("result-at", () => ending.at);
    screen.bind("result-glow", () => ending.glow);
    screen.bind("result-turns", () => `Turns taken: ${ending.turns}`);
    for (const hero of [0, 1, 2]) {
      screen.bind(`hero${hero}-alpha`, () => ending.part(hero).alpha);
      screen.bind(`hero${hero}-at`, () => ending.part(hero).at);
      screen.bind(`hero${hero}-tint`, () => (ending.standing[hero] ? "#ffffff" : "#4c5266"));
    }
    // What its button leads to: the battle after one that is won, the same again after one that is lost.
    screen.bind("again-name", () =>
      ending.result !== "Victory" ? "Try again" : levelAfter(this.#level?.id ?? "") ? "Next battle" : "Play again",
    );
    screen.bind("again-alpha", () => ending.part(3).alpha);
    screen.bind("again-at", () => ending.part(3).at);
    screen.on("look", (item) => {
      const unit = byId((item as { id: string }).id);
      if (unit.hp > 0 && this.#choosing && !this.#aim) this.#give({ kind: "look", unit });
    });
    screen.on("again", () => this.#give({ kind: "yes" }));
    // Temporary, for trying the battles: leaves this one for the next, as if it were won.
    screen.on("skip", () => {
      const next = levelAfter(this.#level?.id ?? "") ?? levels[0];
      reach(this.game.storage, next.id);
      this.game.loadScene(next.id);
    });
    screen.on("turn-left", () => this.#camera.turn(-1));
    screen.on("turn-right", () => this.#camera.turn(1));
    screen.on("camera-up", () => this.#camera.raise(1));
    screen.on("camera-down", () => this.#camera.raise(-1));
    screen.on("field-drag", (by) => {
      this.#dragging = true;
      this.#camera.drag((by as [number, number])[0]);
    });
    screen.on("field-tap", () => {
      const { x, y } = this.runtime.input.pointer;
      const tile = this.#under(x, y, true);
      if (tile) this.#give({ kind: "tile", tile });
    });
  }

  /**
   * The tile a point of the display means: that of the unit whose body is there, unless it is one to move to and
   * nothing is aimed.
   */
  #under(x: number, y: number, units = !!this.#aim || this.#commands): Tile | undefined {
    const tile = this.#tileAt(x, y);
    if (!units || this.#facing || (!this.#aim && this.#reach.some((reached) => reached.tile === tile))) return tile;
    const tiles = this.#bodiesAt(x, y).map((unit) => this.#tilesOf(unit));
    const aimed = (at: Tile) => !!this.#aim?.tiles.includes(at);
    // One that can be aimed at comes before whoever is in its way.
    return tiles.flat().find(aimed) ?? (tile && aimed(tile) ? tile : undefined) ?? tiles[0]?.[0] ?? tile;
  }

  /** The units whose bodies are at a point of the display, first the one whose middle is nearest it for its size. */
  #bodiesAt(x: number, y: number): Unit[] {
    const [px, py] = [x / this.#scale, y / this.#scale];
    return this.#living
      .map((unit) => {
        const [ux, uy, uz] = unit.view.position;
        const [foot, head] = [this.#seen([ux, uy, uz]), this.#seen([ux, uy + unit.view.height, uz])];
        const tall = Math.max(1, foot[1] - head[1]);
        // Its height is to the joint of its head, which goes on above that.
        const within = py >= head[1] - tall * 0.35 && py <= foot[1] + tall * 0.1;
        return { unit, off: within ? Math.abs(px - (foot[0] + head[0]) / 2) / (tall * 0.4) : Infinity };
      })
      .filter(({ off }) => off <= 1)
      .sort((one, other) => one.off - other.off)
      .map(({ unit }) => unit);
  }

  get #viewport(): HTMLCanvasElement {
    return this.runtime.canvas;
  }
  #tileAt(x: number, y: number) {
    const { eye, ray } = this.#camera.ray(x, y);
    return tileAlong(this.#map, eye, ray);
  }
  /** Those still standing. The fallen take no turn and are in no one's way. */
  get #living() {
    return this.#units.filter(({ hp }) => hp > 0);
  }
  get #canSettle() {
    return !!this.#result || (this.#commands && (!this.#aim || !!this.#aim.tile));
  }
  get #canGoBack() {
    return this.#commands && this.#canUndo;
  }
  #unitOn = (tile: Tile) => this.#living.find((unit) => covers(unit, tile));
  #others = (unit: Unit) => this.#living.filter((other) => other !== unit);

  #ask(): Promise<Command> {
    return new Promise((resolve) => (this.#answer = resolve));
  }
  #give(command: Command) {
    const answer = this.#answer;
    this.#answer = undefined;
    answer?.(command);
  }
  /** Waits for so many updates of play. */
  #pause(updates: number) {
    return new Promise<void>((done) => this.#waits.push({ updates, done }));
  }
}
