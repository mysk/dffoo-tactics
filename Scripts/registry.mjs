import { scriptDefinitions as definitionsOf } from "@memoriaengine/runtime/scripts";
import { createField, mapOf } from "../src/presentation/fieldExtension.ts";
import { facingYaw, tileCentre } from "../src/presentation/space.ts";
import "../src/presentation/page.css";
import "../src/unitComponent.ts";

/** What the game adds to every runtime that shows its scenes: the battlefield. */
export const runtimeExtensions = () => [createField()];

const made = definitionsOf(import.meta.glob("./**/*.ts", { eager: true }));
export const scriptDefinitions = new Map(
  [...made].map(([path, definition]) => [path.replace(/^\.\//, "Scripts/"), definition]),
);

/** Scenes name a script by the path it is defined under. No script has been moved. */
export const resolveScriptPath = (path) => path;

/** The Editor's Scene view stands each unit on the tile it starts from, as the battle does. */
export function previewScene(scene) {
  const map = mapOf(scene.id);
  if (!map) return undefined;
  return {
    ...scene,
    entities: scene.entities.map((entity) => {
      const unit = entity.components.find(({ type }) => type === "unit");
      const tile = unit && map.at(unit.x, unit.z);
      if (!tile) return entity;
      const transform = {
        ...entity.transform,
        position: tileCentre(map, tile),
        rotation: [0, facingYaw(unit.facing), 0],
      };
      return { ...entity, transform };
    }),
  };
}
