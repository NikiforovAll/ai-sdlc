import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LineCounter, parseDocument, stringify } from 'yaml';
import { chainText, crumbOf, isAnchor, keyToAnchor, SHELF_KIND } from '../src/lib/anchor.ts';
import { parseHash, tokenToKey } from '../src/lib/url-state.ts';
import { address, checkTeam } from './check.mjs';
import { list, referencesOf, walkActivities } from '../src/lib/refs.ts';

const SHELF = Object.fromEntries(Object.entries(SHELF_KIND).map(([shelf, kind]) => [kind, shelf]));

/** An anchor as given, or the one a page link names — with the document the link was read in. */
function toAnchor(ref, processIds) {
  if (isAnchor(ref)) return { anchor: ref };
  if (!/[#/]/.test(ref)) throw new Error(`"${ref}" is not an anchor (kind:id, or team) and not a page link`);

  const cut = ref.indexOf('#');
  const state = parseHash(cut < 0 ? '' : ref.slice(cut + 1));
  const page = (cut < 0 ? ref : ref.slice(0, cut)).split('?')[0].replace(/\/$/, '').split('/').pop();
  const doc = state.doc ?? page;
  const here = processIds.includes(doc) ? `process:${doc}` : 'team';

  const key = state.open ? tokenToKey(state.open) : null;
  if (!key || key === '__process' || key === '__open') return { anchor: here };
  if (key === '__team') return { anchor: 'team' };
  if (key.startsWith('open:')) return { anchor: `process:${key.slice(5)}` };
  const anchor = keyToAnchor(key);
  if (!isAnchor(anchor)) throw new Error(`the link opens "${state.open}", which names no node`);
  return { anchor, within: here === 'team' ? undefined : here };
}

const chainOf = (doc, parents) => [`process:${doc.id}`, ...parents.map((p) => `activity:${p.id}`)];

function usesOf(shelf, id, a) {
  const refs = [...referencesOf(a, '')].filter((r) => r.kind === shelf && r.id === id);
  return [...new Set(refs.map((r) => r.as))];
}

function locate(anchor, teamDir, { team, docs, fileOf }) {
  const teamFile = join(teamDir, 'team.yaml');
  if (anchor === 'team') {
    const { name, note, version, status } = team ?? {};
    return { matches: [{ file: teamFile, path: '', chain: [], node: { name, note, version, status } }] };
  }

  const kind = anchor.slice(0, anchor.indexOf(':'));
  const id = crumbOf(anchor);

  if (kind === 'process') {
    const doc = docs.find((d) => d.id === id);
    if (!doc) return { matches: [] };
    const node = { ...doc.data, activities: list(doc.data?.activities).map((a) => a?.id) };
    return { matches: [{ file: doc.file, path: '', chain: [], node }] };
  }

  if (kind === 'activity') {
    const matches = [];
    for (const doc of docs) {
      for (const { activity, path, parents } of walkActivities(doc.data)) {
        if (activity.id !== id) continue;
        matches.push({ file: doc.file, path, chain: chainOf(doc, parents), node: activity });
      }
    }
    return { matches };
  }

  const shelf = SHELF[kind];
  const index = list(team?.[shelf]).findIndex((e) => e?.id === id);
  if (index < 0) return { matches: [] };

  const uses = [];
  for (const doc of docs) {
    for (const { activity, parents } of walkActivities(doc.data)) {
      const as = usesOf(shelf, id, activity);
      if (as.length) uses.push({ anchor: `activity:${activity.id}`, chain: chainOf(doc, parents), as });
    }
    if (kind === 'artifact' && doc.data?.constraint?.artifact === id) {
      uses.push({ anchor: `process:${doc.id}`, chain: [], as: ['constraint'] });
    }
  }
  if (kind === 'harness') {
    for (const t of list(team?.tools)) {
      if (t?.harness === id) uses.push({ anchor: `tool:${t.id}`, chain: [], as: ['harness'] });
    }
  }

  const file = fileOf[shelf] ?? teamFile;
  return { matches: [{ file, path: `${shelf}.${index}`, chain: [], node: team[shelf][index] }], uses };
}

async function lineOf(file, path, cache) {
  if (!cache.has(file)) {
    const lineCounter = new LineCounter();
    cache.set(file, { doc: parseDocument(await readFile(file, 'utf8'), { lineCounter }), lineCounter });
  }
  const { doc, lineCounter } = cache.get(file);
  const keys = path ? path.split('.').map((k) => (/^\d+$/.test(k) ? Number(k) : k)) : [];
  const node = keys.length ? doc.getIn(keys, true) : doc.contents;
  return node?.range ? lineCounter.linePos(node.range[0]).line : 1;
}

export async function showAnchor(teamDir, ref, within) {
  const loaded = await checkTeam(teamDir);
  const { annotations } = loaded.notes;
  // A note id is an address too: it stands for the node the note is about, in the chain it was written in.
  const byId = annotations.find((a) => a.id === ref);
  const asked = within;
  if (byId) {
    ref = byId.anchor;
    within ??= byId.context?.at(-1);
  }
  const { anchor, within: linked } = toAnchor(ref, loaded.docs.map((d) => d.id));
  within ??= linked;
  if (within !== undefined && !isAnchor(within)) throw new Error(`--in "${within}" is not an anchor`);

  let { matches, uses } = locate(anchor, teamDir, loaded);
  if (matches.length === 0) throw new Error(`no ${anchor} in ${address(teamDir)}`);

  // The chain a note was written in can stop holding after an edit. Asked for by
  // note id, the node and the note still print, with the broken chain said beside them.
  let stale;
  const lost = (message) => {
    if (!byId || asked !== undefined) throw new Error(message);
    stale = message;
    within = undefined;
  };

  let context;
  if (within) {
    if (uses) {
      const kept = uses.filter((u) => u.anchor === within || u.chain.includes(within));
      if (kept.length === 0) lost(`${anchor} is not used in ${within}`);
      else {
        uses = kept;
        const exact = uses.find((u) => u.anchor === within);
        context = exact ? [...exact.chain, exact.anchor] : [within];
      }
    } else {
      const kept = matches.filter((m) => m.chain.includes(within));
      if (kept.length === 0) lost(`${anchor} is not in ${within}`);
      else matches = kept;
    }
  }
  if (!context && !uses && matches.length === 1 && matches[0].chain.length) context = matches[0].chain;

  const cache = new Map();
  for (const m of matches) m.line = await lineOf(m.file, m.path, cache);
  const notes = annotations
    // A process is shown with every note its file holds, so one command lists a whole subset.
    .filter((a) =>
      anchor.startsWith('process:')
        ? a.process === anchor.slice('process:'.length)
        : a.anchor === anchor && (!within || a.host === within || a.context?.includes(within))
    )
    .map(({ id, anchor: about, host, file, line, by, status, replyTo, note }) => ({ id, host, ...(about === host ? {} : { about }), file, line, by, status, replyTo, note }));
  return { team: teamDir, anchor, context, matches, uses, notes, ...(stale ? { stale } : {}) };
}

function reportShow(r) {
  const out = [];
  for (const m of r.matches) {
    out.push(`${r.anchor}${m.node?.name ? `  ${m.node.name}` : ''}`);
    out.push(`  ${address(m.file)}:${m.line}${m.path ? `  ${m.path}` : ''}`);
    if (m.chain.length) out.push(`  in ${chainText(m.chain)}`);
    out.push('', stringify(m.node).trimEnd().replace(/^/gm, '    '), '');
  }
  if (r.uses?.length) {
    out.push('used by');
    for (const u of r.uses) out.push(`  ${chainText([...u.chain, u.anchor])}  ${u.as.join(', ')}`);
  } else if (r.uses) out.push('used by nothing');
  if (r.notes.length) {
    out.push('', 'notes');
    for (const n of r.notes) out.push(`  ${n.id}  ${address(n.file)}:${n.line}${n.host === r.anchor ? '' : `  on ${n.host}`}${n.about ? `  about ${n.about}` : ''}${n.replyTo ? `  ↳ ${n.replyTo}` : ''}`, `    ${n.note.replace(/\n/g, '\n    ')}`);
  }
  if (r.matches.length > 1) out.push(`${r.matches.length} nodes carry this id — name one with --in process:<id>`);
  if (r.stale) out.push('', `the note's chain no longer holds: ${r.stale}`);
  console.log(out.join('\n').trimEnd());
}

export async function cmdShow(teamDir, ref, values) {
  if (!ref) throw new Error('missing <anchor-or-link> — kind:id, team, or a link copied from the served page');
  const result = await showAnchor(teamDir, ref, values.in);
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else reportShow(result);
}
