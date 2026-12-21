// `status` describes how far along a team document is (D-AUTH-5). It is not a
// gate and never fails: mid-authoring the honest answer is "incomplete", and an
// incomplete document is the normal state, not a problem.
//
// The split from `check` is deliberate. `check` answers "is this legal" and its
// exit code has to mean one thing. This answers "how far along is this", and
// counts open slots rather than flagging them — an open slot is the roadmap.
import { basename } from 'node:path';
import { threadsOf } from '../src/lib/anchor.ts';
import { CATALOG_KEYS } from '../src/lib/schema.ts';
import { list, teamRefs, walkActivities } from '../src/lib/refs.ts';
import { address, checkTeam } from './check.mjs';

// Every shelf an id can be resolved against, in the order the report reads them.
const KINDS = ['roles', ...CATALOG_KEYS];

const ids = (entries) => new Set(list(entries).map((e) => e?.id).filter((id) => typeof id === 'string'));

export async function describeTeam(teamDir) {
  const { problems, team, docs, fileOf, notes } = await checkTeam(teamDir);

  const catalog = Object.fromEntries(KINDS.map((k) => [k, ids(team?.[k])]));
  const seen = Object.fromEntries(KINDS.map((k) => [k, new Set()]));
  const dangling = [];

  // One pass records both halves of the reference: what a catalog entry is used
  // by, and what a use names that no catalog defines.
  const refer = (kind, id, file, path) => {
    if (typeof id !== 'string') return;
    seen[kind].add(id);
    if (!catalog[kind].has(id)) dangling.push({ kind, id, file, path });
  };

  // The tool shelf may be a file of its own, and a dangling harness id is only
  // actionable when the address names the file the line is actually in.
  const fileOfProcess = new Map(docs.map((d) => [d.id, d.file]));
  for (const r of teamRefs(team, docs.map((d) => ({ slug: d.id, data: d.data })))) {
    refer(r.kind, r.id, r.process ? fileOfProcess.get(r.process) : fileOf.tools, r.path);
  }

  let activities = 0;
  let filled = 0;
  let open = 0;
  let unclaimed = 0;
  let groups = 0;
  let stages = 0;

  for (const { file, data } of docs) {
    const stageIds = ids(data?.stages);
    stages += stageIds.size;

    for (const { activity: a, path } of walkActivities(data)) {
      activities += 1;

      // A fill counts as filled whether or not it names a tool: the state is
      // declared by `tooling:`, and only the reference to the catalog depends on
      // there being a tool id to refer to.
      if (a.tooling) filled += 1;
      // Declared, not inferred, and counted rather than subtracted: the third
      // state is work the team does itself, and a state nobody counts is a state
      // the next one silently lands in.
      // A step that only holds sub-steps has its state in its children; counting
      // it as unclaimed would report one unit of work twice.
      if (a.open) open += 1;
      else if (!a.tooling && list(a.activities).length) groups += 1;
      else if (!a.tooling) unclaimed += 1;

      // A sub-activity inherits its parent's stage, so only the top level names one.
      if (typeof a.stage === 'string' && !path.includes('.activities.') && !stageIds.has(a.stage)) {
        dangling.push({ kind: 'stages', id: a.stage, file, path: `${path}.stage` });
      }
    }
  }

  const unused = Object.fromEntries(
    Object.entries(catalog).map(([kind, set]) => [kind, [...set].filter((id) => !seen[kind].has(id))])
  );

  return {
    id: basename(teamDir),
    name: typeof team?.name === 'string' ? team.name : null,
    version: team?.version ?? null,
    state: team?.status ?? 'living',
    processes: docs.map((d) => d.id),
    counts: {
      stages,
      activities,
      filled,
      open,
      unclaimed,
      groups,
      ...Object.fromEntries(KINDS.map((k) => [k, catalog[k].size])),
    },
    unused,
    dangling,
    notes: { open: threadsOf(notes.annotations).length, dangling: notes.dangling, orphans: notes.orphans },
    problems,
  };
}

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

function row(label, count, note) {
  const cells = `  ${label.padEnd(16)}${String(count).padStart(3)}`;
  return note ? `${cells}   ${note}` : cells;
}

export function reportStatus(s) {
  const out = [];
  const head = [s.name ?? '(unnamed)', s.version ? `v${s.version}` : null, String(s.state).toUpperCase()]
    .filter(Boolean)
    .join(' · ');
  out.push(`${s.id} — ${head}`, '');

  const c = s.counts;
  out.push(row('processes', s.processes.length, s.processes.join(' ')));
  out.push(row('stages', c.stages));
  // Counted, not flagged: the gap between blueprint and fill is the signal the
  // document exists to show, so this line must read as an inventory.
  out.push(
    row(
      'activities',
      c.activities,
      [
        `${c.filled} filled`,
        plural(c.open, 'open slot'),
        `${c.unclaimed} unclaimed`,
        c.groups ? plural(c.groups, 'group') : null,
      ]
        .filter(Boolean)
        .join(' · ')
    )
  );

  for (const kind of KINDS) {
    const idle = s.unused[kind];
    out.push(row(kind, c[kind], idle.length ? `${idle.length} unreferenced: ${idle.join(' ')}` : ''));
  }

  if (s.dangling.length) {
    out.push('', '  ids referenced but not in a catalog');
    for (const d of s.dangling) {
      out.push(`    ${address(d.file)}  ${d.path}  →  ${d.id}`);
    }
  }

  out.push(row('annotations', s.notes.open, s.notes.open ? 'open — `ai-sdlc annotations` lists them' : ''));
  if (s.notes.dangling.length) {
    out.push('', '  notes about an entry that is not in the document');
    for (const d of s.notes.dangling) out.push(`    ${address(d.file)}  ${d.id}  →  ${d.about}`);
  }
  if (s.notes.orphans.length) {
    out.push('', '  replies to a note that is not in the document');
    for (const o of s.notes.orphans) out.push(`    ${address(o.file)}  ${o.id}  ↳  ${o.replyTo}`);
  }

  if (s.problems.length) {
    out.push('', `  ${plural(s.problems.length, 'schema problem')} — run \`ai-sdlc check\` to read them`);
  }

  console.log(out.join('\n'));
}
