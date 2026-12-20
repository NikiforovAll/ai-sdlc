// What an annotation is allowed to point at — see `_plans/spec-annotations.md`.
//
// Its own module, free of `node:`, because both ends of the write path need it:
// the browser mints an anchor and the dev-server endpoint accepts or rejects
// one. Stated in one place, they cannot drift into a client that writes an
// anchor the server answers 400 to.
//
// `team` is the only kind that stands alone: one team renders per run, so there
// is nothing to disambiguate it from.
export const ANCHOR_KINDS = [
  'activity',
  'artifact',
  'event',
  'harness',
  'process',
  'role',
  'tool',
] as const;

/** Ids are kebab-case. The source of the rule `schema.ts` enforces on the YAML. */
export const ID_PATTERN = '[a-z0-9][a-z0-9-]*';

export const ANCHOR_PATTERN = `^(team|(${ANCHOR_KINDS.join('|')}):${ID_PATTERN})$`;

const ANCHOR = new RegExp(ANCHOR_PATTERN);

export const isAnchor = (s: unknown): s is string => typeof s === 'string' && ANCHOR.test(s);

/** A note is a sentence about one node, not a document. Held by the textarea and the endpoint alike. */
export const MAX_NOTE = 4000;

// The document is nested, so a node alone is not where the reader was looking:
// a tool is drawn under every activity that fills with it, and `tool:ci-workflows`
// read out of an inbox does not say which one was on screen. The context is the
// rest of that answer — the anchors above the one chosen, outermost first.
//
// It is context, not address: the anchor is still the record (D-ANN-2), and a
// note survives an edit that moves the node whether or not the chain still holds.

/** Document → … → the link above the anchor. Bounded so a deep figure cannot grow the file. */
export const MAX_CONTEXT = 6;

// One normaliser, not a guard, and not one per door. Every way a chain can
// arrive — minted by the browser, posted to the endpoint, read back out of a
// hand-edited file — is cleaned by this, so the cap cuts the same end and a bad
// crumb costs the same thing everywhere. A predicate would make the endpoint
// reject what the parser repairs, which is how a note posted from a deep figure
// comes back with a chain it did not write.
//
// It cuts from the front: over the cap, the document a note came from is the
// crumb a reader can most easily do without, and the innermost links are the
// ones carrying what the field exists for.
export const toContext = (v: unknown): string[] =>
  (Array.isArray(v) ? v : []).filter(isAnchor).slice(-MAX_CONTEXT);

/** A chain, said the short way: the kind is spelled out by whatever heads the list. */
export const crumbOf = (anchor: string) =>
  anchor === 'team' ? 'document' : anchor.slice(anchor.indexOf(':') + 1);

/** A drawer key as an anchor. A bare key is an activity id; a `__` key is a drawer panel, which names no node. */
export const keyToAnchor = (key: string | null | undefined) =>
  !key || key.startsWith('__') ? null : key.includes(':') ? key : `activity:${key}`;

export const chainText = (anchors: string[]) => anchors.map(crumbOf).join(' → ');

/** The catalog key in the team document, and the anchor kind of the entries it lists. */
export const SHELF_KIND = { roles: 'role', artifacts: 'artifact', harnesses: 'harness', events: 'event', tools: 'tool' } as const;

/** What a list says about a note before its sentence: that it waits for an answer, and who wrote it. */
export const noteTag = (a: { status?: string; by?: string }) =>
  [a.status && a.status !== 'open' ? a.status : null, a.by ? `by ${a.by}` : null].filter(Boolean).join(', ');

/**
 * A note and the replies under it, which read and count as one. A reply whose
 * note is gone heads a thread of its own, so it is still listed.
 */
export function threadsOf<T extends { id: string; replyTo?: string }>(notes: T[]): { root: T; replies: T[] }[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const rootOf = (note: T) => {
    const seen = new Set<string>();
    let n = note;
    while (n.replyTo && byId.has(n.replyTo) && !seen.has(n.id)) {
      seen.add(n.id);
      n = byId.get(n.replyTo)!;
    }
    return n;
  };
  const threads = new Map<string, { root: T; replies: T[] }>();
  for (const n of notes) {
    const root = rootOf(n);
    const thread = threads.get(root.id) ?? { root, replies: [] };
    if (n !== root) thread.replies.push(n);
    threads.set(root.id, thread);
  }
  return [...threads.values()];
}

/** The thread ends on a note from an agent or a terminal: an answer or a question the reader has not replied to. */
export const awaitsReader = (thread: { root: { by?: string }; replies: { by?: string }[] }) =>
  Boolean((thread.replies.at(-1) ?? thread.root).by);

/** Where the layer writes. Minted by the browser, matched by the dev middleware. */
export const ANNOTATIONS_ROUTE = '__annotations';
