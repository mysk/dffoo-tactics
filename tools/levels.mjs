// Makes the scenes of the battles after the first, from Config/levels.json and the first battle's own scene: its
// camera, its stage and its interface, with the units each battle lists. Run it again after changing either. It
// also lists the scenes in the project file. A scene made here is written over, so change what it is made from.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { levels } from "../src/tactics/levels.ts";

const here = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const read = async (path) => JSON.parse(await readFile(here(path), "utf8"));
const [first, ...later] = levels;
const template = await read(`Scenes/${first.id}.scene.json`);
const { grows, kinds, battles } = await read("Config/levels.json");
const unitOf = (entity) => entity.components.find(({ type }) => type === "unit");
// The pictures of the units stand in the interface in the order the first battle has them.
const pictures = [...new Set(template.entities.flatMap((entity) => unitOf(entity)?.portrait ?? []))];

for (const [index, level] of later.entries()) {
  const battle = battles.find(({ id }) => id === level.id);
  if (!battle) throw new Error(`Config/levels.json has no battle ${level.id}.`);
  const map = await read(`Config/Maps/${level.id}.json`);
  const counts = {};
  const units = battle.units.map(({ kind, name, at: [x, z], facing }) => {
    const { of, times = {}, ...set } = kinds[kind] ?? {};
    const base = template.entities.find(({ id }) => id === of);
    if (!base) throw new Error(`${level.id}: there is no kind ${kind}.`);
    const entity = structuredClone(base);
    const unit = unitOf(entity);
    const grown = 1 + grows[unit.team] * (index + 1);
    Object.assign(unit, set, { x, z, facing });
    for (const stat of ["hp", "power"]) unit[stat] = Math.round(unit[stat] * (times[stat] ?? 1) * grown);
    counts[kind] = (counts[kind] ?? 0) + 1;
    entity.id = unit.team === "party" ? of : `${kind}-${counts[kind]}`;
    entity.name = name ?? base.name;
    return entity;
  });
  // The fields a scene shows a unit by are read by their places in the first battle's.
  units.sort((a, b) => pictures.indexOf(unitOf(a).portrait) - pictures.indexOf(unitOf(b).portrait));
  const shown = [...new Set(units.map((entity) => unitOf(entity).portrait))];
  if (shown.some((picture, place) => picture !== pictures[place]))
    throw new Error(`${level.id}: it has to hold each kind of unit before the last it holds, as the first battle lists them.`);
  const scene = {
    ...template,
    id: level.id,
    name: map.name,
    entities: [...template.entities.filter((entity) => !unitOf(entity)), ...units],
  };
  await writeFile(here(`Scenes/${level.id}.scene.json`), `${JSON.stringify(scene, null, 2)}\n`);
  console.log(`${map.name}: ${units.length} units`);
}

// The project lists its scenes: where the game starts, and then the battles in their order.
const projectFile = "dffoo-tactics.project.json";
const text = await readFile(here(projectFile), "utf8");
const project = JSON.parse(text);
const listed = [project.scenes[0], ...levels.map(({ id }) => ({ id, file: `Scenes/${id}.scene.json` }))];
const lines = listed.map((scene) => `    ${JSON.stringify(scene).replaceAll('":', '": ').replaceAll(',"', ', "').replace("{", "{ ").replace("}", " }")}`);
await writeFile(here(projectFile), text.replace(/"scenes": \[[^\]]*\]/, `"scenes": [\n${lines.join(",\n")}\n  ]`));
