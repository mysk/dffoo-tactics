import assert from "node:assert/strict";
import { test } from "node:test";
import { shows } from "../src/presentation/actions.ts";
import { allSounds, heard, voices } from "../src/presentation/sounds.ts";
import { abilities, skillsets } from "../src/tactics/abilities.ts";

test("every ability is heard, and nothing of it begins once it is over", () => {
  for (const id of Object.keys(abilities)) {
    const { sounds, says = [] } = heard[id] ?? assert.fail(`${id} has no sound`);
    const { updates, lead = 26 } = shows[id];
    for (const { at, sound } of [...sounds, ...says]) assert.ok(at >= -lead && at < updates, `${id}: ${sound}`);
  }
});

test("everyone has a voice, and no sound is asked for twice over", () => {
  for (const name of Object.keys(skillsets))
    if (name !== "none") assert.ok(voices[name as keyof typeof voices].falls.length, name);
  assert.equal(new Set(allSounds()).size, allSounds().length);
});
