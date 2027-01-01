import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { blast, damage, resisted, skillsets, struck, type Fighter } from "../src/tactics/abilities.ts";
import {
  exAfter,
  exFull,
  levelAfter,
  levelOf,
  levels,
  orbAfter,
  orbMost,
  wrathsPassed,
} from "../src/tactics/levels.ts";
import { distance, footing, places, readMap } from "../src/tactics/map.ts";
import { destinations, explore } from "../src/tactics/movement.ts";

const json = (path: string) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const flat = (heights: string[], ground?: string[]) =>
  readMap({
    name: "test",
    heights,
    ground: ground ?? heights.map((row) => "g".repeat(row.split(" ").length)),
    ramps: heights.map((row) => ".".repeat(row.split(" ").length)),
    props: [],
  });
const fighter = (more: Partial<Fighter> = {}): Fighter => ({
  x: 0,
  z: 0,
  team: "party",
  facing: "e",
  hp: 100,
  mp: 100,
  maxHp: 100,
  power: 20,
  weak: "none",
  statuses: {},
  ...more,
});
const [plain] = skillsets.ramza;
const holy = skillsets.agrias.find(({ element }) => element === "holy")!;

test("the battles follow one another, and the last leads to none", () => {
  assert.equal(levels.length, 8);
  assert.equal(new Set(levels.map(({ id }) => id)).size, levels.length);
  assert.equal(levelAfter("green-field")?.id, "hillside-road");
  assert.equal(levelAfter(levels.at(-1)!.id), undefined);
  assert.equal(levelOf("nowhere"), undefined);
  // What a battle brings stays for those after it.
  assert.deepEqual(
    levels.map(({ ex }) => ex),
    [false, false, false, false, false, true, true, true],
  );
  assert.equal(levels.at(-1)!.orb, 4);
});

test("each battle has a scene and a map, on which everyone stands and the party can get at its foes", () => {
  const project = json("dffoo-tactics.project.json");
  for (const { id, name } of levels) {
    assert.ok(project.scenes.some((scene: { id: string }) => scene.id === id), `${id} is in the project`);
    const map = readMap(json(`Config/Maps/${id}.json`));
    const scene = json(`Scenes/${id}.scene.json`);
    assert.equal(scene.name, name);
    assert.equal(map.name, name);
    const units = scene.entities.flatMap((entity: { components: { type: string }[] }) =>
      entity.components.filter(({ type }) => type === "unit"),
    ) as (Fighter & { move: number; jump: number })[];
    const taken = units.flatMap((unit) => places(unit).map(({ x, z }) => `${x},${z}`));
    assert.equal(new Set(taken).size, taken.length, `${id}: no two stand on one tile`);
    for (const unit of units) assert.notEqual(footing(map, unit), undefined, `${id}: ${unit.x},${unit.z} can be stood on`);
    const party = units.filter(({ team }) => team === "party");
    assert.equal(party.length, 3);
    const [walker] = party;
    const ways = explore(map, walker, [], Infinity);
    for (const foe of units.filter(({ team }) => team === "enemy"))
      assert.ok(
        ways.some(({ tile }) => distance(tile, foe) === 1),
        `${id}: the party can come beside the foe at ${foe.x},${foe.z}`,
      );
  }
});

test("a resistance halves plain blows or those of an element, and nothing else", () => {
  const map = flat(["0 0"]);
  const [user, target] = [fighter(), fighter({ x: 1, team: "enemy", facing: "w" })];
  const full = damage(map, user, plain, target, true);
  assert.equal(damage(map, user, plain, { ...target, resists: "blows" }, true), Math.round(full / 2));
  assert.equal(damage(map, user, plain, { ...target, resists: "elements" }, true), full);
  assert.ok(resisted(holy, "elements"));
  assert.ok(!resisted(holy, "blows"));
  assert.ok(!resisted(plain));
});

test("a full EX gauge makes the next blows count for more, and they spend it", () => {
  const map = flat(["0 0"]);
  const [user, target] = [fighter(), fighter({ x: 1, team: "enemy", facing: "w" })];
  const full = damage(map, user, plain, target, true);
  assert.equal(damage(map, { ...user, boost: 1.5 }, plain, target, true), Math.round(full * 1.5));
  assert.deepEqual(exAfter(50, false, true), { ex: 75, spent: false });
  assert.deepEqual(exAfter(90, false, true), { ex: exFull, spent: false });
  assert.deepEqual(exAfter(exFull, true, true), { ex: 0, spent: true });
  // What does no damage keeps a full gauge for what does.
  assert.equal(exAfter(exFull, true, false).spent, false);
});

test("one that goes off strikes everyone beside it, of either side", () => {
  const sapper = fighter({ x: 1, z: 1, team: "enemy" });
  const units = [
    sapper,
    fighter({ x: 1, z: 0 }),
    fighter({ x: 2, z: 1, team: "enemy" }),
    fighter({ x: 3, z: 1 }),
    fighter({ x: 0, z: 1, hp: 0 }),
  ];
  assert.deepEqual(
    struck(sapper, blast, sapper, units).map(({ x, z }) => `${x},${z}`),
    ["1,0", "2,1"],
  );
});

test("one that flies is stopped by no cliff, no water and no foe", () => {
  const map = flat(["0 9 0 0"], ["gggw"]);
  const walker = { x: 0, z: 0, team: "a", move: 3, jump: 3 };
  assert.deepEqual(destinations(map, walker, []), []);
  const reached = destinations(map, { ...walker, flying: true }, [{ x: 2, z: 0, team: "b" }]);
  // It goes over its foe, comes down beyond, and the water costs it no more.
  assert.deepEqual(
    reached.map(({ tile, cost }) => [tile.x, cost]),
    [[1, 1], [3, 3]],
  );
});

test("one that strikes back does so once at a half of its HP and once at a fifth", () => {
  assert.equal(wrathsPassed(51, 100), 0);
  assert.equal(wrathsPassed(50, 100), 1);
  assert.equal(wrathsPassed(21, 100), 1);
  assert.equal(wrathsPassed(20, 100), 2);
});

test("an orb falls by one a turn, and rises where its bearer was struck as it asks", () => {
  assert.equal(orbAfter(4, false), 3);
  assert.equal(orbAfter(4, true), 5);
  assert.equal(orbAfter(orbMost, true), orbMost - 1);
  assert.equal(orbAfter(1, false), 0);
});
