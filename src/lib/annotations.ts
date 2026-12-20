// The annotation store — see `_plans/spec-annotations.md`.
//
// A reader's note lives in the document, in an `annotations:` list on the node
// it is about (D-ANN-18). A note about one use of a shared entry sits on the
// activity that uses it and names the entry in `about:`.
//
// This module is imported from both sides — the dev-server endpoint that writes
// and the CLI that reads — so it stays on `node:` and `yaml` alone. Nothing here
// touches Astro. What the browser needs too lives in `anchor.ts`, which is free
// of `node:` for that reason.
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { Document, isMap, isScalar, isSeq, LineCounter, parse, parseDocument } from 'yaml';
import { chainText, isAnchor, SHELF_KIND, threadsOf, toContext } from './anchor.ts';
import { teamFiles } from './load.ts';
import { annotation, type AnnotationEntry } from './schema.ts';

export interface Annotation {
  id: string;
  /** `kind:id` naming a node in the model — or bare `team`, the whole document. */
  anchor: string;
  /** Where the anchor sits: the anchors above it, outermost first. */
  context?: string[];
  created: string;
  note: string;
  by?: string;
  status?: string;
  /** The id of the note this one answers. */
  replyTo?: string;
  /** The node the note sits on, which is the anchor unless the note has an `about`. */
  host?: string;
  /** The process whose file holds the note. Absent for a note in the team file or a catalog. */
  process?: string;
  file?: string;
  line?: number;
}

export interface Store {
  annotations: Annotation[];
  /** Entries and files this module could not read as a note. */
  problems: { file: string; problem: string }[];
}

/** A new note names its anchor. A reply names the note it answers, and takes that note's place in the document. */
export type Draft = Pick<Annotation, 'note' | 'by' | 'status'> & Partial<Pick<Annotation, 'anchor' | 'context' | 'replyTo'>>;

const ID = /^[a-z0-9]{6}$/;
const KEY = 'annotations';
const HOST = /^(activity|process):/;

type Path = (string | number)[];

/** A node that can hold notes, and where it is. */
interface Site {
  path: Path;
  anchor: string;
  context: string[];
}

interface Source {
  file: string;
  text: string;
  doc: Document;
  lines: LineCounter;
  /** The document as plain data, as it was read. */
  data: unknown;
  /** The process this file is, when it is one. */
  process?: string;
  sites: Site[];
}

type Entry = AnnotationEntry;

interface Found {
  annotation: Annotation;
  /** The `about` as written, whether or not it names a node. */
  about: unknown;
  source: Source;
  site: Site;
  index: number;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const at = (data: unknown, path: Path) =>
  path.reduce<unknown>((node, key) => (node as Record<string | number, unknown> | undefined)?.[key], data);

const withContext = (context: string[]) => (context.length ? { context } : {});

function* activitySites(activities: unknown, path: Path, context: string[]): Generator<Site> {
  for (const [i, a] of list(activities).entries()) {
    const anchor = isObj(a) ? `activity:${a.id}` : '';
    if (!isAnchor(anchor)) continue;
    const here = [...path, 'activities', i];
    yield { path: here, anchor, context };
    yield* activitySites((a as Record<string, unknown>).activities, here, [...context, anchor]);
  }
}

function* shelfSites(data: Record<string, unknown>): Generator<Site> {
  for (const [shelf, kind] of Object.entries(SHELF_KIND)) {
    for (const [i, e] of list(data[shelf]).entries()) {
      const anchor = isObj(e) ? `${kind}:${e.id}` : '';
      if (isAnchor(anchor)) yield { path: [shelf, i], anchor, context: [] };
    }
  }
}

async function open(
  file: string,
  sitesOf: (data: Record<string, unknown>) => Iterable<Site>,
  problems: Store['problems'],
  process?: string
): Promise<Source | null> {
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) return null;
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  if (doc.errors.length) {
    problems.push({ file, problem: doc.errors[0].message.split('\n')[0] });
    return null;
  }
  const data = doc.toJS();
  return { file, text, doc, lines, data, ...(process ? { process } : {}), sites: isObj(data) ? [...sitesOf(data)] : [] };
}

async function sources(teamDir: string, problems: Store['problems'] = []): Promise<Source[]> {
  const dir = resolve(teamDir);
  const [teamFile, ...catalogFiles] = teamFiles(dir);
  const procDir = join(dir, 'processes');
  const procFiles = (await readdir(procDir).catch(() => [] as string[])).filter((n) => n.endsWith('.yaml')).sort();

  const opened = await Promise.all([
    open(teamFile, (d) => [{ path: [], anchor: 'team', context: [] }, ...shelfSites(d)], problems),
    ...catalogFiles.map((f) => open(f, shelfSites, problems)),
    ...procFiles.map((name) => {
      const id = basename(name, '.yaml');
      const anchor = `process:${id}`;
      return open(
        join(procDir, name),
        (d) => (isAnchor(anchor) ? [{ path: [], anchor, context: [] }, ...activitySites(d.activities, [], [anchor])] : []),
        problems,
        id
      );
    }),
  ]);
  return opened.filter((s) => s !== null);
}

// Where a note is, in the terms the page and the CLI use: the anchor and the
// context are read from the node it sits on, plus its `about`.
const placed = (source: Source, site: Site, about?: string | null) => ({
  anchor: about ?? site.anchor,
  ...withContext(toContext(about ? [...site.context, site.anchor] : site.context)),
  host: site.anchor,
  ...(source.process ? { process: source.process } : {}),
  file: source.file,
});

const inOrder = (found: Found[]) =>
  found.map((f) => f.annotation).sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));

function find(all: Source[], problems: Store['problems'] = []): Found[] {
  const found: Found[] = [];
  for (const source of all) {
    for (const site of source.sites) {
      for (const [index, e] of list((at(source.data, site.path) as Record<string, unknown> | undefined)?.[KEY]).entries()) {
        if (!isObj(e) || typeof e.id !== 'string' || !ID.test(e.id) || typeof e.text !== 'string' || !e.text.trim()) {
          problems.push({ file: source.file, problem: `${site.anchor}: ${KEY}.${index} is not a note` });
          continue;
        }
        const about = isAnchor(e.about) && e.about !== site.anchor ? e.about : null;
        const item = source.doc.getIn([...site.path, KEY, index], true);
        found.push({
          source,
          site,
          index,
          about: e.about,
          annotation: {
            id: e.id,
            created: typeof e.created === 'string' ? e.created : '',
            note: e.text.trim(),
            ...(typeof e.by === 'string' ? { by: e.by } : {}),
            ...(typeof e.status === 'string' ? { status: e.status } : {}),
            ...(typeof e['reply-to'] === 'string' ? { replyTo: e['reply-to'] } : {}),
            ...placed(source, site, about),
            line: isMap(item) && item.range ? source.lines.linePos(item.range[0]).line : 1,
          },
        });
      }
    }
  }
  return found;
}

export async function readAnnotations(teamDir: string): Promise<Store> {
  const problems: Store['problems'] = [];
  return { annotations: inOrder(find(await sources(teamDir, problems), problems)), problems };
}

/**
 * The node a draft is written on, and the entry it is about when that is another
 * node. A chain that does not hold is refused: a note filed on the nearest thing
 * that happens to carry the id says something the reader did not.
 */
function hostOf(all: Source[], anchor: string, above: unknown): { source: Source; site: Site; about?: string } {
  const context = toContext(above);
  const named = (anchor: string, above: string[]) => {
    const chain = above.filter((c) => HOST.test(c));
    const hits = all
      .flatMap((source) => source.sites.filter((s) => s.anchor === anchor).map((site) => ({ source, site })))
      .filter(({ site }) => chain.every((c) => site.context.includes(c)));
    if (hits.length > 1) throw new Error(`"${anchor}" is in more than one place — name the process it sits in`);
    if (!hits.length) throw new Error(`no "${anchor}"${chain.length ? ` in ${chainText(chain)}` : ''} in this document`);
    return hits[0];
  };

  if (anchor !== 'team' && !HOST.test(anchor)) {
    const i = context.findLastIndex((c) => HOST.test(c));
    if (i >= 0) return { ...named(context[i], context.slice(0, i)), about: anchor };
  }
  return named(anchor, context);
}

// A reply sits in the list of the note it answers and is about what that note
// is about. A reply to a reply joins the same thread, so a thread is one deep.
function besideOf(found: Found[], id: string) {
  const root = threadOf(found, id)?.root;
  const top = found.find((f) => f.annotation === root);
  if (!top) throw new Error(`no note "${id}" to reply to`);
  const { anchor, host } = top.annotation;
  return { source: top.source, site: top.site, ...(anchor === host ? {} : { about: anchor }), replyTo: top.annotation.id };
}

const threadOf = (found: Found[], id: string) =>
  threadsOf(found.map((f) => f.annotation)).find((t) => t.root.id === id || t.replies.some((r) => r.id === id));

/** A note and every reply under it, replies first: the order they are deleted in. A reply goes alone. */
function withReplies(found: Found[], id: string): Found[] {
  const thread = threadOf(found, id);
  if (!thread) return [];
  const notes = thread.root.id === id ? [...thread.replies, thread.root] : thread.replies.filter((r) => r.id === id);
  return notes.map((n) => found.find((f) => f.annotation === n)!);
}

const eolOf = (text: string) => (/\r\n/.test(text) ? '\r\n' : '\n');
const lineStart = (text: string, offset: number) => text.lastIndexOf('\n', offset - 1) + 1;
/** The offset just past the line that ends the node whose value ends at `offset`. */
const lineEnd = (text: string, offset: number) => {
  if (offset > 0 && text[offset - 1] === '\n') return offset;
  const next = text.indexOf('\n', offset);
  return next < 0 ? text.length : next + 1;
};
const splice = (text: string, from: number, to: number, insert: string, eol: string) =>
  text.slice(0, from) + (from > 0 && text[from - 1] !== '\n' && insert ? eol : '') + insert + text.slice(to);

// `text` and `created` are always quoted or a block: Astro reads the file with a
// YAML 1.1 parser, which turns a bare `2026-01-15` or `0b101` into a date or a number.
function entryNode(doc: Document, entry: Entry) {
  const node = doc.createNode(entry);
  if (isMap(node)) {
    for (const key of ['created', 'text'] as const) {
      const scalar = node.get(key, true);
      if (isScalar(scalar)) scalar.type = key === 'text' && entry.text.includes('\n') ? 'BLOCK_LITERAL' : 'QUOTE_DOUBLE';
    }
  }
  return node;
}

function render(entry: Entry, indent: number, eol: string) {
  const pad = ' '.repeat(indent);
  const doc = new Document();
  doc.contents = entryNode(doc, entry);
  const body = doc.toString({ lineWidth: 0 }).trimEnd().split('\n');
  return body.map((line, i) => (i === 0 ? `${pad}- ${line}` : line ? `${pad}  ${line}` : '')).join(eol) + eol;
}

/** The indent of the line an item starts on, which is where its `-` sits. */
const dashIndent = (text: string, offset: number) => text.slice(lineStart(text, offset)).search(/\S/);

/**
 * The file with one change made, as text. A change is spliced into the text the
 * author wrote, because `Document.toString()` re-flows every folded scalar in
 * the file. A node shape this cannot place returns null, and the caller falls
 * back to the re-serialized document.
 */
function spliced(source: Source, site: Site, change: { add: Entry } | { edit: number; entry: Entry } | { drop: number }) {
  const { text, doc, lines } = source;
  const eol = eolOf(text);
  const node = site.path.length ? doc.getIn(site.path) : doc.contents;
  if (!isMap(node) || node.flow || !node.items.length) return null;
  const pair = node.items.find((p) => isScalar(p.key) && p.key.value === KEY);
  const seq = pair?.value;
  const block = isSeq(seq) && !seq.flow && seq.items.length > 0 && seq.range ? seq : null;

  if ('add' in change) {
    if (block) {
      const first = block.items[0];
      if (!isMap(first) || !first.range) return null;
      const end = lineEnd(text, block.range![1]);
      return splice(text, end, end, render(change.add, dashIndent(text, first.range[0]), eol), eol);
    }
    const key = node.items[0].key;
    if (!isScalar(key) || !key.range || !node.range) return null;
    const indent = lines.linePos(key.range[0]).col - 1;
    const fresh = `${' '.repeat(indent)}${KEY}:${eol}${render(change.add, indent + 2, eol)}`;
    if (!pair) {
      const end = lineEnd(text, node.range[1]);
      return splice(text, end, end, fresh, eol);
    }
    // The key is there with nothing under it (`annotations: []`, or bare): its lines are replaced.
    if (!isScalar(pair.key) || !pair.key.range) return null;
    const value = pair.value as { range?: [number, number, number] | null } | null;
    const from = lineStart(text, pair.key.range[0]);
    return splice(text, from, lineEnd(text, Math.max(pair.key.range[1], value?.range?.[1] ?? 0)), fresh, eol);
  }

  if (!block || !isScalar(pair?.key) || !pair.key.range) return null;
  const index = 'edit' in change ? change.edit : change.drop;
  const item = block.items[index];
  if (!isMap(item) || !item.range) return null;
  const from = lineStart(text, item.range[0]);
  const to = lineEnd(text, item.range[1]);
  if ('edit' in change) {
    return splice(text, from, to, render(change.entry, dashIndent(text, from), eol), eol);
  }
  return block.items.length > 1
    ? splice(text, from, to, '', eol)
    : splice(text, lineStart(text, pair.key.range[0]), lineEnd(text, block.range![1]), '', eol);
}

const sameData = (text: string, want: unknown) => {
  try {
    return JSON.stringify(parse(text)) === JSON.stringify(want);
  } catch {
    return false;
  }
};

export interface Filter {
  /** A process id, with or without the `process:` prefix. */
  process?: string;
  /** Keeps the notes written at or after this moment. */
  since?: string;
}

// A subset an agent can drain in one pass. `process` is where the note is
// stored, so a note on a shared entry itself is in no process: a change there
// reaches every process that uses the entry, and it is triaged on its own.
// A thread is kept whole: an answer written after `since` is read with its question.
export function filterAnnotations(annotations: Annotation[], { process, since }: Filter): Annotation[] {
  const id = process?.replace(/^process:/, '');
  const from = since === undefined ? null : Date.parse(since);
  if (from !== null && Number.isNaN(from)) throw new Error(`--since "${since}" is not a date — write 2026-01-15 or a full ISO timestamp`);
  const passes = (a: Annotation) => (id === undefined || a.process === id) && (from === null || Date.parse(a.created) >= from);
  return threadsOf(annotations).flatMap(({ root, replies }) => ([root, ...replies].some(passes) ? [root, ...replies] : []));
}

/** Set by `ai-sdlc export --with-annotations`. A build without it carries no note. */
export const notesKept = (env: Record<string, string | undefined> = process.env) => env.AISDLC_EXPORT_NOTES === '1';

// The exported file leaves the machine that built it, and `file` is a path on that machine.
export const exportedNotes = (annotations: Annotation[]): Annotation[] => annotations.map(({ file, line, ...note }) => note);

class Stale extends Error {}

async function commit(source: Source, text: string | null, apply: (doc: Document) => void) {
  apply(source.doc);
  const want = source.doc.toJS();
  let out = text;
  if (out === null || !sameData(out, want)) {
    console.warn(`${source.file}: rewritten whole — this node is written in a shape a note cannot be spliced into`);
    out = source.doc.toString({ lineWidth: 0 }).replace(/\r?\n/g, eolOf(source.text));
  }
  if ((await readFile(source.file, 'utf8')) !== source.text) throw new Stale(`${source.file} changed while the note was being written`);
  await replaceFile(source.file, out);
}

/** Renamed into place, so a reader in another process never sees half a file. */
export async function replaceFile(file: string, text: string) {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text, 'utf8');
  try {
    // Windows refuses the rename while a watcher or an editor holds the file open for a moment.
    await retry(() => rename(tmp, file), (err) => BUSY.includes((err as { code?: string }).code ?? ''));
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

/** A path outside the team folder for what the tool keeps about it, so writing there does not wake the watcher. */
export const scratchOf = (teamDir: string, name: string) =>
  join(tmpdir(), `ai-sdlc-${name}-${createHash('sha1').update(resolve(teamDir).toLowerCase()).digest('hex').slice(0, 16)}`);

const BUSY = ['EPERM', 'EBUSY', 'EACCES'];
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function retry<T>(job: () => Promise<T>, again: (err: unknown) => boolean, tries = 6): Promise<T> {
  for (let left = tries; ; left--) {
    try {
      return await job();
    } catch (err) {
      if (left === 0 || !again(err)) throw err;
      await pause(30);
    }
  }
}

// One writer per folder across processes: the dev server and the CLI beside it
// would each read the file before the other wrote it. The lock is a directory
// outside the folder, so taking it does not wake the watcher.
const STALE_LOCK = 10_000;

async function locked<T>(teamDir: string, job: () => Promise<T>): Promise<T> {
  const lock = `${scratchOf(teamDir, 'notes')}.lock`;
  for (const started = Date.now(); ; ) {
    try {
      await mkdir(lock);
      break;
    } catch (err) {
      if ((err as { code?: string }).code !== 'EEXIST' && !BUSY.includes((err as { code?: string }).code ?? '')) throw err;
      const age = await stat(lock).then((s) => Date.now() - s.mtimeMs, () => 0);
      if (age > STALE_LOCK) await rm(lock, { recursive: true, force: true });
      else if (Date.now() - started > 2 * STALE_LOCK) throw new Error(`another process is writing notes in ${teamDir}`);
      else await pause(15 + Math.random() * 30);
    }
  }
  try {
    return await job();
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

// In turn inside this process, under the lock across processes. A file that an
// editor or an agent changed between the read and the write is read again.
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(teamDir: string, job: () => Promise<T>): Promise<T> => {
  const guarded = () => locked(teamDir, () => retry(job, (err) => err instanceof Stale, 3));
  const run = queue.then(guarded, guarded);
  queue = run.catch(() => {});
  return run;
};

// The one statement of what a note may hold, for every door that writes one:
// the page's endpoint, the CLI, and whatever calls the store next.
function valid<T>(schema: { safeParse(v: unknown): { success: boolean; data?: T; error?: { issues: { path: PropertyKey[]; message: string }[] } } }, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data as T;
  const [{ path, message }] = result.error!.issues;
  throw new Error(`not a note — ${path.length ? `${path.join('.')}: ` : ''}${message}`);
}

export const writeAnnotation = (teamDir: string, draft: Draft): Promise<Annotation> =>
  inTurn(teamDir, async () => {
    const all = await sources(teamDir);
    const found = find(all);
    if (!draft.replyTo && !draft.anchor) throw new Error('a note names its anchor, or the note it replies to');
    const where: { source: Source; site: Site; about?: string; replyTo?: string } = draft.replyTo
      ? besideOf(found, draft.replyTo)
      : hostOf(all, draft.anchor!, draft.context);
    const { source, site, about, replyTo } = where;

    const taken = new Set(found.map((f) => f.annotation.id));
    // An id YAML would read as a number has to be quoted, and a hand that copies it drops the quotes.
    let id = randomBytes(3).toString('hex');
    while (taken.has(id) || /^\d+(e\d+)?$/.test(id)) id = randomBytes(3).toString('hex');

    const entry = valid<Entry>(annotation, {
      id,
      created: new Date().toISOString(),
      ...(draft.by ? { by: draft.by } : {}),
      ...(draft.status ? { status: draft.status } : {}),
      ...(about ? { about } : {}),
      ...(replyTo ? { 'reply-to': replyTo } : {}),
      text: draft.note.trim(),
    });
    const path = [...site.path, KEY];
    await commit(source, spliced(source, site, { add: entry }), (doc) => {
      const seq = doc.getIn(path);
      if (isSeq(seq) && !seq.flow) doc.addIn(path, entryNode(doc, entry));
      else doc.setIn(path, doc.createNode([...(isSeq(seq) ? (seq.toJS(doc) as Entry[]) : []), entry]));
    });
    return {
      id,
      created: entry.created,
      note: entry.text,
      ...(entry.by ? { by: entry.by } : {}),
      ...(entry.status ? { status: entry.status } : {}),
      ...(replyTo ? { replyTo } : {}),
      ...placed(source, site, about),
    };
  });

const byId = async (teamDir: string, id: string) =>
  ID.test(id) ? (find(await sources(teamDir)).find((f) => f.annotation.id === id) ?? null) : null;

export const updateAnnotation = (teamDir: string, id: string, note: string): Promise<Annotation | null> =>
  inTurn(teamDir, async () => {
    const hit = await byId(teamDir, id);
    if (!hit) return null;
    const { source, site, index } = hit;
    const path = [...site.path, KEY, index];
    const text = valid<string>(annotation.shape.text, note.trim());
    const entry: Entry = { ...(source.doc.getIn(path) as { toJS(d: Document): Entry }).toJS(source.doc), text };
    await commit(source, spliced(source, site, { edit: index, entry }), (doc) => doc.setIn(path, entryNode(doc, entry)));
    return { ...hit.annotation, note: text };
  });

// Resolving is deleting (D-ANN-9): the document is the record, and a note whose
// change is already in the YAML is noise. Its replies go with it, one write
// each and the note itself last, so a write that fails leaves the note to try again.
/** How many notes were deleted: the note and its replies. 0 when there is no such note. */
export const resolveAnnotation = (teamDir: string, id: string): Promise<number> => {
  let gone = 0;
  return inTurn(teamDir, async () => {
    for (;;) {
      const [hit] = ID.test(id) ? withReplies(find(await sources(teamDir)), id) : [];
      if (!hit) return gone;
      const { source, site, index } = hit;
      const path = [...site.path, KEY];
      await commit(source, spliced(source, site, { drop: index }), (doc) => {
        doc.deleteIn([...path, index]);
        const left = doc.getIn(path);
        if (isSeq(left) && left.items.length === 0) doc.deleteIn(path);
      });
      gone++;
    }
  });
};

export interface Audit {
  /** Faults that lose or misdirect a note: an id used twice, a list on a node that cannot hold one. */
  problems: { file: string; path: string; message: string }[];
  /** Notes whose `about` names nothing in the document. Schema-legal, so `status` reports them. */
  dangling: { file: string; id: string; about: string }[];
  /** Replies whose note is not in the document. Schema-legal too. */
  orphans: { file: string; id: string; replyTo: string }[];
  annotations: Annotation[];
}

export async function auditAnnotations(teamDir: string): Promise<Audit> {
  const all = await sources(teamDir);
  const found = find(all);
  const problems: Audit['problems'] = [];
  const pathOf = (f: Found) => [...f.site.path, KEY, f.index, 'id'].join('.');

  const first = new Map<string, Found>();
  for (const f of found) {
    const seen = first.get(f.annotation.id);
    if (!seen) first.set(f.annotation.id, f);
    else problems.push({ file: f.source.file, path: pathOf(f), message: `note id "${f.annotation.id}" is already used at ${basename(seen.source.file)} ${pathOf(seen)} — a note id is unique in the folder` });
  }

  for (const source of all) {
    const holders = new Set(source.sites.map((s) => s.path.join('.')));
    const walk = (node: unknown, path: Path) => {
      if (Array.isArray(node)) node.forEach((child, i) => walk(child, [...path, i]));
      if (!isObj(node)) return;
      for (const [key, child] of Object.entries(node)) {
        if (key !== KEY) walk(child, [...path, key]);
        else if (!holders.has(path.join('.'))) {
          problems.push({ file: source.file, path: [...path, KEY].join('.'), message: 'notes cannot sit here — the team, a process, an activity and a catalog entry take `annotations:`' });
        }
      }
    };
    walk(source.data, []);
  }

  const anchors = new Set(all.flatMap((s) => s.sites.map((site) => site.anchor)));
  const dangling = found
    .filter((f) => typeof f.about === 'string' && !anchors.has(f.about))
    .map((f) => ({ file: f.source.file, id: f.annotation.id, about: f.about as string }));
  const orphans = found
    .filter((f) => f.annotation.replyTo && !first.has(f.annotation.replyTo))
    .map((f) => ({ file: f.source.file, id: f.annotation.id, replyTo: f.annotation.replyTo! }));
  return { problems, dangling, orphans, annotations: inOrder(found) };
}
