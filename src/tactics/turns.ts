// Charge time: each unit's CT grows by its speed, and at 100 it takes a turn.

export type Charging = { id: string; speed: number; ct: number; statuses?: { haste?: number } };
/** How fast its CT grows. */
const pace = ({ speed, statuses }: Charging) => speed * (statuses?.haste ? 1.5 : 1);
export const fullCharge = 100;
/** What a turn costs: a unit that does less with it comes round sooner. */
export const turnCost = (moved: boolean, acted = false) => 60 + (moved ? 20 : 0) + (acted ? 20 : 0);

/** Runs the clock to the next turn, and answers whose it is. The first in the list goes first where two tie. */
export function nextTurn<T extends Charging>(units: readonly T[]): T {
  if (!units.some(({ speed }) => speed > 0)) throw new Error("No unit has any speed.");
  for (;;) {
    const ready = units.filter(({ ct }) => ct >= fullCharge);
    if (ready.length) return ready.reduce((first, unit) => (unit.ct > first.ct ? unit : first));
    for (const unit of units) unit.ct += pace(unit);
  }
}

/** The turns to come, the one being taken first, as if everyone moves and does no more. */
export function forecast(units: readonly Charging[], active: string, count: number): string[] {
  const clock = units.map(({ id, speed, ct, statuses }) => ({ id, speed, ct, statuses }));
  const order = [active];
  clock.find(({ id }) => id === active)!.ct -= turnCost(true);
  while (order.length < count) {
    const unit = nextTurn(clock);
    order.push(unit.id);
    unit.ct -= turnCost(true);
  }
  return order;
}
