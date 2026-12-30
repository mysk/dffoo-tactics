/** The letter that tells apart those of one name, as in Goblin A. */
export const letterOf = ({ name }: { name: string }) => name.match(/ ([A-Z])$/)?.[1] ?? "";

/** How much room the plate over a target takes. */
const plateRoom = [196, 76];
/** Where plates stand, by the foot of each, so that none lies over another: the lowest stay and others go up. */
export function apart(wanted: readonly (readonly [number, number])[]): [number, number][] {
  const placed: [number, number][] = [];
  const at = wanted.map(([x, y]): [number, number] => [x, y]);
  for (const plate of [...at].sort((a, b) => b[1] - a[1])) {
    const over = ([x, y]: [number, number]) =>
      Math.abs(x - plate[0]) < plateRoom[0] && Math.abs(y - plate[1]) < plateRoom[1];
    for (let other = placed.find(over); other; other = placed.find(over)) plate[1] = other[1] - plateRoom[1];
    placed.push(plate);
  }
  return at;
}

/** Where an icon of the turn strip stands: the first apart from the rest, as the original has them. */
const slot = (index: number) => (index ? 60 + (index - 1) * 50 : 0);
/** The updates the strip takes to move on. */
const slide = 24;
/** Where the strip ends: an icon fades over the last of the way there. */
const end = 370;

/** The order of turns, whose icons go to their new places as a turn ends. */
export class TurnStrip {
  icons: { id: string; now: number; from: number; to: number }[] = [];
  #age = slide;

  set(ids: readonly string[], moved: boolean) {
    if (!moved && ids.length === this.icons.length && ids.every((id, index) => this.icons[index].id === id)) return;
    const old = this.icons.slice(moved ? 1 : 0);
    const first = !this.icons.length;
    this.icons = ids.map((id, index) => {
      const at = old.findIndex((icon) => icon.id === id);
      const to = slot(index);
      const from = first ? to : at < 0 ? slot(index + 1) : old.splice(at, 1)[0].now;
      return { id, now: from, from, to };
    });
    this.#age = first ? slide : 0;
  }
  update() {
    if (this.#age >= slide) return;
    const share = ++this.#age / slide;
    const eased = (Math.sin((share * Math.PI) / 2) + share) / 2;
    for (const icon of this.icons) icon.now = icon.from + (icon.to - icon.from) * eased;
  }
  alpha = (at: number) => Math.max(0, Math.min(1, (end - at) / 50));
}
