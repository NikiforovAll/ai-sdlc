// What an activity refers to, read from the raw document. Both readers need it
// before the document is known to be valid — `status` to report an id no catalog
// defines, the served page to mark it — so it takes plain data, not the schema's types.
import { SHELF_KIND } from './anchor.ts';

type Obj = Record<string, any>;
type Shelf = keyof typeof SHELF_KIND;

export const list = (x: unknown): any[] => (Array.isArray(x) ? x : []);

// Every activity, sub-activities included, with the YAML path that addresses it
// — a dangling id is only actionable if you can find the line that wrote it.
export function walkActivities(doc: Obj | null | undefined) {
  const out: { activity: Obj; path: string; parents: Obj[] }[] = [];
  const walk = (a: unknown, path: string, parents: Obj[]) => {
    if (!a || typeof a !== 'object') return;
    out.push({ activity: a, path, parents });
    list((a as Obj).activities).forEach((c, i) => walk(c, `${path}.activities.${i}`, [...parents, a as Obj]));
  };
  list(doc?.activities).forEach((a, i) => walk(a, `activities.${i}`, []));
  return out;
}

export function* referencesOf(a: Obj, path: string): Generator<{ kind: Shelf; id: unknown; as: string; path: string }> {
  for (const [i, r] of list(a.roles).entries()) yield { kind: 'roles', id: r, as: 'roles', path: `${path}.roles.${i}` };
  for (const field of ['consumes', 'produces']) {
    for (const [i, x] of list(a[field]).entries()) yield { kind: 'artifacts', id: x, as: field, path: `${path}.${field}.${i}` };
  }
  if (a.tooling?.tool) yield { kind: 'tools', id: a.tooling.tool, as: 'tooling', path: `${path}.tooling.tool` };
  for (const [i, r] of list(a.recommends).entries()) {
    yield { kind: 'tools', id: r?.tool, as: 'recommends', path: `${path}.recommends.${i}.tool` };
    if (r?.event) yield { kind: 'events', id: r.event, as: 'recommends', path: `${path}.recommends.${i}.event` };
  }
}

export interface BrokenRef {
  /** The anchor the reference names, which no catalog entry answers to. */
  anchor: string;
  process?: string;
  /** The activity that wrote the reference, when one did. */
  activity?: string;
}

export interface TeamRef {
  kind: Shelf;
  id: unknown;
  /** The YAML path of the line that wrote the reference, inside its own file. */
  path: string;
  process?: string;
  activity?: string;
}

/** Every reference the document makes to a catalog entry, whether or not the entry exists. */
export function* teamRefs(team: Obj | null | undefined, processes: { slug: string; data: Obj | null | undefined }[]): Generator<TeamRef> {
  for (const [i, t] of list(team?.tools).entries()) yield { kind: 'harnesses', id: t?.harness, path: `tools.${i}.harness` };
  for (const { slug, data } of processes) {
    for (const { activity, path } of walkActivities(data)) {
      for (const r of referencesOf(activity, path)) yield { kind: r.kind, id: r.id, path: r.path, process: slug, activity: activity.id };
    }
    yield { kind: 'artifacts', id: data?.constraint?.artifact, path: 'constraint.artifact', process: slug };
  }
}

export function brokenRefs(team: Obj, processes: { slug: string; data: Obj }[]): BrokenRef[] {
  const known = Object.fromEntries(
    Object.keys(SHELF_KIND).map((shelf) => [shelf, new Set(list(team[shelf]).map((e) => e?.id))])
  ) as Record<Shelf, Set<unknown>>;
  return [...teamRefs(team, processes)]
    .filter((r) => typeof r.id === 'string' && !known[r.kind].has(r.id))
    .map(({ kind, id, process, activity }) => ({
      anchor: `${SHELF_KIND[kind]}:${id}`,
      ...(process ? { process } : {}),
      ...(activity ? { activity } : {}),
    }));
}
