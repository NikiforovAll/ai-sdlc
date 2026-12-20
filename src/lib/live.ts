import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { replaceFile, scratchOf } from './annotations.ts';

interface Note {
  id: string;
  note: string;
  by?: string;
}

export interface Thread {
  root: Note;
  replies: Note[];
}

export interface Sent {
  seq: number;
  ids: string[];
  /** Per thread, a digest of what the reader had written in it when it was last sent. */
  said: Record<string, string>;
}

export interface Agent {
  taken: number;
  done: number;
  beat: number;
}

export interface LiveView {
  agent: 'listening' | 'working' | 'away';
  queued: string[];
  working: string[];
}

export const BEAT = 2_000;
const FRESH = 3 * BEAT;
const WORK = 30 * 60_000;

// Outside the team folder, like the write lock: a file inside it would wake the
// dev-server watcher on every heartbeat. Each file has one writer, the page's
// server or the waiting agent, so neither takes a lock.
export const liveDir = (teamDir: string) => scratchOf(teamDir, 'live');

async function read<T>(teamDir: string, name: string, empty: T): Promise<T> {
  try {
    return { ...empty, ...(JSON.parse(await readFile(join(liveDir(teamDir), name), 'utf8')) as T) };
  } catch {
    return empty;
  }
}

async function write(teamDir: string, name: string, value: unknown) {
  const dir = liveDir(teamDir);
  await mkdir(dir, { recursive: true });
  await replaceFile(join(dir, name), JSON.stringify(value));
}

const readSent = (teamDir: string) => read<Sent>(teamDir, 'sent.json', { seq: 0, ids: [], said: {} });
const readAgent = (teamDir: string) => read<Agent>(teamDir, 'agent.json', { taken: 0, done: 0, beat: 0 });

// A note with `by` came from an agent or a terminal, not from the page.
const saidIn = (thread: Thread) => {
  const own = [thread.root, ...thread.replies].filter((n) => !n.by);
  return own.length ? createHash('sha1').update(own.map((n) => `${n.id} ${n.note}`).join('\n')).digest('hex').slice(0, 16) : '';
};

/**
 * The threads the reader wrote in since they were last sent: a new note, an
 * edit or a reply. What an agent writes sends nothing, so a thread it only
 * answered is not handed back to it.
 */
export const unsentOf = (threads: Thread[], sent: Pick<Sent, 'said'>): string[] =>
  threads.filter((t) => saidIn(t) && sent.said[t.root.id] !== saidIn(t)).map((t) => t.root.id);

export const readUnsent = async (teamDir: string, threads: Thread[]) => unsentOf(threads, await readSent(teamDir));

/** Null when the reader wrote nothing new. A batch nobody took yet is kept and grows. */
export async function sendBatch(teamDir: string, threads: Thread[]): Promise<Sent | null> {
  const [sent, agent] = await Promise.all([readSent(teamDir), readAgent(teamDir)]);
  const fresh = unsentOf(threads, sent);
  if (!fresh.length) return null;
  const open = new Set(threads.map((t) => t.root.id));
  const waiting = sent.seq > agent.taken ? sent.ids.filter((id) => open.has(id) && !fresh.includes(id)) : [];
  const next: Sent = {
    seq: sent.seq + 1,
    ids: [...waiting, ...fresh],
    said: Object.fromEntries(threads.map((t) => [t.root.id, saidIn(t)])),
  };
  await write(teamDir, 'sent.json', next);
  return next;
}

/** The agent is back on the line: what it took before is no longer in work. */
export async function beginWait(teamDir: string, now = Date.now()) {
  const agent = await readAgent(teamDir);
  await write(teamDir, 'agent.json', { ...agent, done: agent.taken, beat: now });
}

/** The ids of a batch nobody took yet, or null. The same call is the heartbeat. */
export async function takeBatch(teamDir: string, now = Date.now()): Promise<string[] | null> {
  const [sent, agent] = await Promise.all([readSent(teamDir), readAgent(teamDir)]);
  const fresh = sent.seq > agent.taken;
  await write(teamDir, 'agent.json', { ...agent, beat: now, ...(fresh ? { taken: sent.seq } : {}) });
  return fresh ? sent.ids : null;
}

// One timestamp serves both states: while a batch is in work it is when the
// batch was taken, and while the agent waits it is the last heartbeat.
export function liveView(sent: Sent, agent: Agent, now: number): LiveView {
  const age = now - agent.beat;
  const state = agent.taken > agent.done ? (age < WORK ? 'working' : 'away') : age < FRESH ? 'listening' : 'away';
  return {
    agent: state,
    queued: sent.seq > agent.taken ? sent.ids : [],
    working: state === 'working' && agent.taken === sent.seq ? sent.ids : [],
  };
}

export async function readLive(teamDir: string, now = Date.now()): Promise<LiveView> {
  const [sent, agent] = await Promise.all([readSent(teamDir), readAgent(teamDir)]);
  return liveView(sent, agent, now);
}
