import type { Reach } from './docs';

export type Slot = Reach & {
  need: string;
  consumes: string[];
  produces: string[];
  constraint: boolean;
};

export type SlotAxis = 'process' | 'role';

export interface SlotGroup {
  name: string;
  slots: Slot[];
}

export const SLOTS_SLUG = 'open-slots';

/** Routes are flat, so a process file cannot take the name of a page. */
export const PAGES = ['export', SLOTS_SLUG];

export function slotGroups(slots: Slot[], by: SlotAxis): SlotGroup[] {
  const pairs = slots.flatMap((s) => (by === 'process' ? [s.process] : s.roles).map((name) => ({ name, s })));
  return [...Map.groupBy(pairs, (p) => p.name)].map(([name, list]) => ({
    name,
    slots: list.map((p) => p.s).sort((a, b) => Number(b.constraint) - Number(a.constraint)),
  }));
}
