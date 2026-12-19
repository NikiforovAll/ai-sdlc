// `annotations` — the reading half of the annotation layer (D-ANN-12).
//
// Two verbs, and they are the whole consumption path: list what readers left,
// and delete one that has been dealt with. Resolving is deleting (D-ANN-9) — the
// YAML is the record, so a note whose change is already in the document is noise.
//
// The notes are part of the team document (D-ANN-18): each sits in the
// `annotations:` list of the node it is about, and `check` validates its shape.
import { chainText, isAnchor, noteTag } from '../src/lib/anchor.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { filterAnnotations, readAnnotations, resolveAnnotation, writeAnnotation } from '../src/lib/annotations.ts';
import { address } from '../src/lib/load.ts';

// `2026-08-30T09:12:44.101Z` → `08-30 09:12`. The year is almost always this one
// and the seconds never matter; what a reader wants is the order and the day.
const when = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(+d)
    ? '?'.padEnd(11)
    : `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ` +
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// Notes are prose and prose wraps; the id and the anchor line up so the list can
// be scanned down the left edge, and the body is indented under them.
const wrap = (s, width, indent) => {
  const out = [];
  let line = '';
  for (const word of s.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out.map((l, i) => (i === 0 ? l : `${indent}${l}`)).join('\n');
};

export function reportAnnotations({ annotations, problems }, teamDir) {
  if (problems.length) {
    for (const p of problems) console.error(`  ${address(p.file)}  ${p.problem}`);
    console.error('');
  }
  if (annotations.length === 0) {
    console.log(`${address(teamDir)} — no open annotations`);
    return;
  }

  // One group per process, in the order the store reads them, then the team and
  // the catalogs: a note on a shared entry reaches every process that uses it.
  const groups = Map.groupBy(annotations, (a) => a.process ?? '');
  const shared = groups.get('');
  groups.delete('');
  if (shared) groups.set('', shared);

  const width = Math.max(...annotations.map((a) => a.anchor.length));
  for (const [id, notes] of groups) {
    console.log(`${id ? `process ${id}` : 'team and catalogs'} — ${notes.length}`);
    for (const a of notes) printNote(a, width);
    console.log('');
  }
  console.log(`${annotations.length} open — ai-sdlc annotations <team-dir> --resolve <id> when one is dealt with`);
}

function printNote(a, width) {
  const head = `  ${a.id} ${when(a.created)} ${a.anchor.padEnd(width)}`;
  const indent = ' '.repeat(head.length + 2);
  const tag = noteTag(a);
  console.log(`${head}  ${wrap(tag ? `[${tag}] ${a.note}` : a.note, 78, indent)}`);
  // Under the sentence, not beside the anchor: a shared catalog entry is drawn
  // under every activity that uses it, so `tool:ci-workflows` alone does not
  // say which one the reader was looking at — but the sentence is still what
  // the eye is here for, and the chain is what it reaches for second.
  if (a.context?.length) console.log(`${indent}in ${chainText(a.context)}`);
}

// The page is one way to leave a note; this is the other, for an agent or a
// person at a terminal. It goes through the same store, so the id is minted and
// the entry lands on the node the page would have chosen.
export async function cmdAnnotate(teamDir, anchor, text, values) {
  if (!isAnchor(anchor)) throw new Error(`"${anchor ?? ''}" is not an anchor — kind:id, or team`);
  if (values.in !== undefined && !isAnchor(values.in)) throw new Error(`--in "${values.in}" is not an anchor`);
  const note = (text ?? '').trim();
  if (!note) throw new Error('missing the note text — ai-sdlc annotate <team-dir> <anchor> "<text>"');

  const made = await writeAnnotation(teamDir, {
    anchor,
    context: values.in ? [values.in] : [],
    note,
    by: values.by,
    status: values.status,
  });
  if (values.json) console.log(JSON.stringify(made, null, 2));
  else console.log(`${made.id}  ${chainText([...(made.context ?? []), made.anchor])}  ${address(made.file)}`);
}

export async function cmdAnnotations(teamDir, values) {
  if (values.resolve) {
    const gone = await resolveAnnotation(teamDir, values.resolve);
    if (!gone) throw new Error(`no annotation "${values.resolve}" in ${teamDir}`);
    console.log(`resolved ${values.resolve}`);
    return;
  }

  const store = await readAnnotations(teamDir);
  const id = values.process?.replace(/^process:/, '');
  if (id !== undefined && !existsSync(join(teamDir, 'processes', `${id}.yaml`))) {
    throw new Error(`no process "${id}" in ${teamDir}`);
  }
  store.annotations = filterAnnotations(store.annotations, values);
  if (values.json) {
    console.log(JSON.stringify({ team: teamDir, ...store }, null, 2));
    return;
  }
  reportAnnotations(store, teamDir);
}
