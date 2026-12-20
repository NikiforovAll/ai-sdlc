export interface ProcGroup<T> {
  /** `null` when no process names a group: the index is then one plain list. */
  name: string | null;
  procs: T[];
}

export const UNGROUPED = 'Other';

export function groupProcs<T extends { data: { group?: string } }>(procs: T[]): ProcGroup<T>[] {
  if (!procs.some((p) => p.data.group)) return [{ name: null, procs }];
  const named = Map.groupBy(procs, (p) => p.data.group ?? '');
  const rest = named.get('');
  named.delete('');
  const groups = [...named].sort(([a], [b]) => a.localeCompare(b)).map(([name, procs]) => ({ name, procs }));
  return rest ? [...groups, { name: UNGROUPED, procs: rest }] : groups;
}
