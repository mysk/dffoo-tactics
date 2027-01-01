import { levelOf, levels } from "./tactics/levels.ts";

/** What keeps a value on the device: the game's own storage. */
type Kept = { get<T>(name: string, fallback: T): T; set(name: string, value: unknown): void };
const name = "battle";

/** The battle the game is at or on its way to, for whatever shows its name before its scene is there. */
export const progress = { heading: levels[0].id };

/** The battle the player has come to: the first, until one has been won. */
export function reached(kept: Kept): string {
  const id = kept.get<unknown>(name, undefined);
  return typeof id === "string" && levelOf(id) ? id : levels[0].id;
}
/** Keeps the battle the player goes on to, and heads there. */
export function reach(kept: Kept, id: string) {
  kept.set(name, id);
  progress.heading = id;
}
