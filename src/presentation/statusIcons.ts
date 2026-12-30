import type { Status } from "../tactics/abilities.ts";

/** Each status's icon: a page of the battle sheet. Those the original gives none have one of its others. */
export const icons: Record<Status, number> = {
  poison: 140,
  malison: 139,
  enervate: 139,
  paralyze: 141,
  shout: 111,
  galvanize: 111,
  bravery: 111,
  attackUp: 467,
  sharp: 128,
  sure: 109,
  haste: 469,
  brace: 114,
};
/** One icon as the interface shows it. */
export type Icon = { at: [number, number]; grow: number; alpha: number; turns: string; page: number };

/** The room one takes up in a row. */
const step = 26;

/**
 * An icon in the row over a unit's head. It comes down onto it from four times its size and jumps as it lands, and
 * then blinks for two seconds. The times are those of the original's.
 */
export function iconAt(
  status: Status,
  turns: number,
  index: number,
  count: number,
  [x, y]: readonly [number, number],
  age: number,
): Icon {
  const grow = age < 10 ? 4 - 0.3 * age : age < 12 ? 1 + 0.3 * (age - 10) : age < 14 ? 1.6 - 0.3 * (age - 12) : 1;
  const blink = Math.abs(((age - 15) % 40) - 20) / 20;
  const alpha = age < 4 ? age / 4 : age >= 15 && age < 135 ? 0.5 + 0.5 * blink : 1;
  return {
    at: [x + (index - (count - 1) / 2) * step, y],
    grow,
    alpha,
    turns: `${Math.min(99, turns)}`,
    page: icons[status],
  };
}
