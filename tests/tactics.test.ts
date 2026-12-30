import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  abilities,
  aimable,
  damage,
  left,
  plan,
  poisonDamage,
  shareOut,
  skillsets,
  sideStruck,
  struck,
  wearOff,
  type Fighter,
} from "../src/tactics/abilities.ts";
import { distance, footing, places, readMap, sideHeight, standing, toward, type MapData } from "../src/tactics/map.ts";
import { approach, climb, destinations, explore, pathTo } from "../src/tactics/movement.ts";
import { forecast, nextTurn } from "../src/tactics/turns.ts";

const flat = (heights: string[], ground?: string[], ramps?: string[], props: MapData["props"] = []) =>
  readMap({
    name: "test",
    heights,
    ground: ground ?? heights.map((row) => "g".repeat(row.split(" ").length)),
    ramps: ramps ?? heights.map((row) => ".".repeat(row.split(" ").length)),
    props,
  });
const names = (reached: { tile: { x: number; z: number } }[]) =>
  reached.map(({ tile }) => `${tile.x},${tile.z}`).sort();
const unit = { x: 0, z: 0, team: "a", move: 2, jump: 2 };

test("a unit moves as far as its move and not onto itself", () => {
  assert.deepEqual(names(destinations(flat(["0 0 0", "0 0 0"]), unit, [])), ["0,1", "1,0", "1,1", "2,0"]);
});
test("a step higher or lower than its jump is no way", () => {
  assert.deepEqual(names(destinations(flat(["0 3 0"]), unit, [])), []);
  assert.deepEqual(names(destinations(flat(["3 0 0"]), unit, [])), []);
  assert.deepEqual(names(destinations(flat(["0 2 0"]), unit, [])), ["1,0", "2,0"]);
});
test("a ramp is climbed where a cliff is not", () => {
  const ramp = flat(["0 0 4"], undefined, [".e."]);
  assert.equal(standing(ramp.at(1, 0)!), 2);
  assert.equal(sideHeight(ramp.at(1, 0)!, "e"), 4);
  assert.equal(climb(ramp.at(1, 0)!, ramp.at(2, 0)!), 0);
  assert.deepEqual(names(destinations(ramp, unit, [])), ["1,0", "2,0"]);
});
test("friends are passed and not stood on; foes and props are in the way", () => {
  const row = flat(["0 0 0"]);
  assert.deepEqual(names(destinations(row, unit, [{ x: 1, z: 0, team: "a" }])), ["2,0"]);
  assert.deepEqual(names(destinations(row, unit, [{ x: 1, z: 0, team: "b" }])), []);
  const tree = flat(["0 0 0"], undefined, undefined, [{ kind: "tree", at: [1, 0], blocks: true }]);
  assert.deepEqual(names(destinations(tree, unit, [])), []);
});
test("water costs two, and the path keeps to the cheaper way", () => {
  const map = flat(["0 0 0", "0 0 0"], ["gwg", "ggg"]);
  const far = destinations(map, { ...unit, move: 4 }, []).find(({ tile }) => tile.x === 2 && tile.z === 1)!;
  assert.equal(far.cost, 3);
  assert.deepEqual(
    pathTo(far).map(({ x, z }) => [x, z]),
    [
      [0, 0],
      [0, 1],
      [1, 1],
      [2, 1],
    ],
  );
});
test("a goblin closes on its nearest foe and stays once beside it", () => {
  const row = flat(["0 0 0 0 0 0"]);
  assert.equal(approach(row, unit, [{ x: 5, z: 0, team: "b" }])!.tile.x, 2);
  assert.equal(approach(row, unit, [{ x: 1, z: 0, team: "b" }]), undefined);
});
test("the faster unit goes first, and the forecast changes nothing", () => {
  const units = [
    { id: "slow", speed: 5, ct: 0 },
    { id: "fast", speed: 10, ct: 0 },
  ];
  assert.equal(nextTurn(units).id, "fast");
  const before = structuredClone(units);
  assert.deepEqual(forecast(units, "fast", 4), ["fast", "fast", "slow", "fast"]);
  assert.deepEqual(units, before);
});
test("directions are by the longer way", () => {
  assert.equal(toward({ x: 0, z: 0 }, { x: 3, z: -1 }), "e");
  assert.equal(toward({ x: 0, z: 0 }, { x: 1, z: -2 }), "n");
});
test("the green field reads, no one starts in the way, and both sides can meet", () => {
  const map = readMap(JSON.parse(readFileSync(new URL("../Config/Maps/green-field.json", import.meta.url), "utf8")));
  const scene = JSON.parse(readFileSync(new URL("../Scenes/green-field.scene.json", import.meta.url), "utf8"));
  const units = scene.entities.flatMap((entity: any) => entity.components.filter((c: any) => c.type === "unit"));
  assert.equal(units.length, 7);
  const stood = units.flatMap(places).map(({ x, z }: any) => `${x},${z}`);
  assert.equal(new Set(stood).size, 10, "the giant takes up four tiles, and no two units one");
  for (const u of units) {
    assert.notEqual(footing(map, u), undefined, `${u.x},${u.z}`);
    const others = units.filter((other: any) => other !== u);
    assert.ok(approach(map, u, others) || others.some((o: any) => o.team !== u.team && distance(o, u) === 1), u.gait);
  }
  // Everyone can get everywhere, and the giant from its seat to most of it.
  const open = map.tiles.filter(({ blocked }) => !blocked).length;
  const roams = (u: any) => explore(map, u, [], Infinity).length;
  assert.equal(roams(units[0]), open);
  assert.ok(roams(units.find(({ size }: any) => size === 2)) > open * 0.55);
  assert.ok(map.tiles.length < map.width * map.depth * 0.85, "its outline is not a square");
});

const fighter = (x: number, z: number, more: Partial<Fighter> = {}): Fighter => ({
  x,
  z,
  team: "a",
  facing: "w",
  hp: 80,
  mp: 60,
  maxHp: 80,
  power: 20,
  weak: "none",
  statuses: {},
  ...more,
});
const { attack, aero, weak, scythe, vidohunir } = abilities;

test("an ability is aimed no farther than its range, and not past its reach in height", () => {
  assert.deepEqual(
    aimable(flat(["0 0 0 0 0"]), { x: 0, z: 0 }, attack).map(({ x }) => x),
    [1, 2, 3],
  );
  assert.deepEqual(
    aimable(flat(["0 7 0"]), { x: 0, z: 0 }, attack).map(({ x }) => x),
    [2],
  );
});
test("an ability strikes the foe it is aimed at, then those around, and never a friend or the fallen", () => {
  const user = fighter(0, 0);
  const [near, far, friend, fallen] = [
    fighter(3, 0, { team: "b" }),
    fighter(5, 0, { team: "b" }),
    fighter(2, 0),
    fighter(4, 0, { team: "b", hp: 0 }),
  ];
  const all = [user, far, friend, fallen, near];
  assert.deepEqual(struck(user, attack, near, all), [near]);
  assert.deepEqual(struck(user, scythe, near, all), [near, far]);
  assert.deepEqual(struck(user, scythe, friend, all), []);
  assert.deepEqual(struck(user, weak, user, all), [user, friend]);
});
test("damage grows from behind, from above and on a weakness, more so with Weak Damage Up", () => {
  const map = flat(["0 0 5"]);
  const user = fighter(0, 0);
  const foe = fighter(1, 0, { team: "b" });
  assert.equal(damage(map, user, attack, foe, true), 20);
  assert.equal(damage(map, user, attack, { ...foe, facing: "n" }, true), 22);
  assert.equal(damage(map, user, attack, { ...foe, facing: "e" }, true), 25);
  assert.equal(damage(map, fighter(2, 0), attack, { ...foe, facing: "e" }, true), 24);
  assert.equal(damage(map, user, aero, foe, true), 28);
  assert.equal(damage(map, user, aero, { ...foe, weak: "wind" }, true), 42);
  assert.equal(damage(map, { ...user, statuses: { sharp: 1 } }, aero, { ...foe, weak: "wind" }, true), 56);
  assert.equal(damage(map, user, vidohunir, foe, false), 36);
});
test("the sides of a unit are told by its facing", () => {
  const target = { x: 2, z: 2, facing: "s" as const };
  assert.equal(sideStruck({ x: 2, z: 4 }, target), "front");
  assert.equal(sideStruck({ x: 2, z: 0 }, target), "back");
  assert.equal(sideStruck({ x: 4, z: 2 }, target), "side");
});
test("hits come to the damage they share", () => {
  assert.deepEqual(shareOut(20, [1, 1, 1]), [7, 6, 7]);
  assert.equal(
    shareOut(71, [1, 1, 1, 1, 1, 4]).reduce((sum, hit) => sum + hit),
    71,
  );
});
test("poison takes a tenth, and what lasts wears off by turns", () => {
  const unit = fighter(0, 0, { statuses: { poison: 2, malison: 1 } });
  assert.equal(poisonDamage(unit), 8);
  wearOff(unit);
  assert.deepEqual(unit.statuses, { poison: 1 });
  wearOff(unit);
  assert.equal(poisonDamage(unit), 0);
});
test("one that is not aimed goes to the party, or to its user alone", () => {
  const [user, friend, foe] = [fighter(0, 0), fighter(4, 0), fighter(1, 0, { team: "b" })];
  assert.deepEqual(struck(user, abilities.galvanize, user, [user, friend, foe]), [user, friend]);
  assert.deepEqual(struck(user, abilities.shout, user, [user, friend, foe]), [user]);
  assert.deepEqual(aimable(flat(["0 0"]), user, abilities.shout), []);
});
test("what raises damage adds up, and so does what a target is under", () => {
  const map = flat(["0 0"]);
  const foe = fighter(1, 0, { team: "b" });
  const hits = (mine: Fighter["statuses"], its: Fighter["statuses"] = {}) =>
    damage(map, fighter(0, 0, { statuses: mine }), abilities["ramza-attack"], { ...foe, statuses: its }, true);
  assert.equal(hits({ shout: 1 }), 26);
  assert.equal(hits({ shout: 1, galvanize: 1, attackUp: 1, bravery: 1, sure: 1 }), 40);
  assert.equal(hits({}, { malison: 1, enervate: 1 }), 29);
  assert.equal(hits({}, { shout: 1 }), 20);
});
test("Judgment Blade paralyses under Debuff Success Up alone", () => {
  assert.equal(left(fighter(0, 0), abilities.judgment), undefined);
  assert.equal(left(fighter(0, 0, { statuses: { sure: 1 } }), abilities.judgment)?.status, "paralyze");
  assert.equal(left(fighter(0, 0), abilities.enervate)?.status, "enervate");
});
test("each skillset begins with an attack that costs nothing, and all else has a price", () => {
  for (const [name, [attack, ...rest]] of Object.entries(skillsets)) {
    if (name === "none") continue;
    assert.ok(attack.power && attack.range, name);
    assert.equal(attack.mp, 0);
    assert.ok(rest.every(({ mp }) => mp > 0));
  }
});

test("the field has any outline, and no one steps off it", () => {
  const map = flat(["0 0 0", "0 0 0"], ["g.g", "ggg"]);
  assert.equal(map.at(1, 0), undefined);
  assert.equal(map.tiles.length, 5);
  assert.deepEqual(names(destinations(map, { ...unit, move: 9 }, [])), ["0,1", "1,1", "2,0", "2,1"]);
});
test("a large unit goes only where all of it fits, and is reached from beside any of its tiles", () => {
  const map = flat(["0 0 0 0", "0 0 0 0", "0 9 9 9"]);
  const large = { ...unit, size: 2 };
  assert.deepEqual(names(destinations(map, large, [])), ["1,0", "2,0"]);
  assert.deepEqual(names(destinations(map, large, [{ x: 3, z: 1, team: "b" }])), ["1,0"]);
  assert.equal(distance(large, { x: 3, z: 1 }), 2);
  const foe = fighter(0, 0, { team: "b", size: 2 });
  assert.deepEqual(struck(fighter(2, 1), abilities["ramza-attack"], { x: 1, z: 1 }, [foe]), [foe]);
});
test("an enemy goes to where it can strike, fells whom it can, and does nothing without a foe in reach", () => {
  const map = flat(["0 0 0 0 0 0"]);
  const goblin = fighter(0, 0, { mp: 0, power: 15 });
  const [near, weak] = [fighter(3, 0, { team: "b" }), fighter(5, 0, { team: "b", hp: 5 })];
  const at = (x: number) => [{ tile: map.at(x, 0)!, cost: x }];
  const strikes = plan(map, goblin, skillsets.goblin, at(2), [goblin, near])!;
  assert.equal(strikes.reached?.tile.x, 2);
  assert.equal(strikes.ability?.id, "goblin-attack");
  const fells = plan(map, goblin, skillsets.goblin, [...at(2), ...at(4)], [goblin, near, weak])!;
  assert.deepEqual([fells.reached?.tile.x, fells.aim?.x], [4, 5]);
  assert.equal(plan(map, goblin, skillsets.goblin, at(1), [goblin, near]), undefined);
});
test("one that braces takes less", () => {
  const map = flat(["0 0"]);
  const foe = fighter(1, 0, { team: "b", statuses: { brace: 2 } });
  assert.equal(damage(map, fighter(0, 0), abilities["ramza-attack"], foe, true), 12);
});
