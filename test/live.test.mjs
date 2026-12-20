import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { beginWait, liveDir, liveView, readLive, readUnsent, sendBatch, takeBatch, unsentOf } from '../src/lib/live.ts';

const NOW = 1_000_000;
const idle = { taken: 0, done: 0, beat: 0 };
const none = { seq: 0, ids: [], said: {} };
const thread = (id, note, ...replies) => ({ root: { id, note }, replies });

test('nobody waits and nothing is sent', () => {
  assert.deepEqual(liveView(none, idle, NOW), { agent: 'away', queued: [], working: [] });
});

test('a batch nobody took is queued', () => {
  const view = liveView({ ...none, seq: 1, ids: ['aaaaaa'] }, idle, NOW);
  assert.deepEqual(view, { agent: 'away', queued: ['aaaaaa'], working: [] });
});

test('a fresh heartbeat is an agent that listens, a stale one is not', () => {
  assert.equal(liveView(none, { ...idle, beat: NOW - 1000 }, NOW).agent, 'listening');
  assert.equal(liveView(none, { ...idle, beat: NOW - 60_000 }, NOW).agent, 'away');
});

test('a taken batch is in work until the agent waits again or goes silent', () => {
  const sent = { ...none, seq: 2, ids: ['aaaaaa', 'bbbbbb'] };
  const took = { taken: 2, done: 1, beat: NOW - 60_000 };
  assert.deepEqual(liveView(sent, took, NOW), { agent: 'working', queued: [], working: sent.ids });
  assert.deepEqual(liveView(sent, { ...took, done: 2, beat: NOW }, NOW), { agent: 'listening', queued: [], working: [] });
  assert.equal(liveView(sent, took, NOW + 31 * 60_000).agent, 'away');
});

test('a batch sent while the agent works waits, and the agent still reads as working', () => {
  const view = liveView({ ...none, seq: 3, ids: ['cccccc'] }, { taken: 2, done: 1, beat: NOW }, NOW);
  assert.deepEqual(view, { agent: 'working', queued: ['cccccc'], working: [] });
});

test('only what the reader wrote since the last send is unsent', () => {
  const question = { root: { id: 'bbbbbb', note: 'which one?', by: 'agent' }, replies: [] };
  assert.deepEqual(unsentOf([thread('aaaaaa', 'one'), question], none), ['aaaaaa']);
});

test('send, take and wait again through the files', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-sdlc-live-test-'));
  t.after(() => Promise.all([dir, liveDir(dir)].map((d) => rm(d, { recursive: true, force: true }))));
  const a = thread('aaaaaa', 'one');
  const b = thread('bbbbbb', 'two');

  await beginWait(dir, NOW);
  assert.equal(await takeBatch(dir, NOW), null);
  assert.equal((await readLive(dir, NOW)).agent, 'listening');

  assert.equal((await sendBatch(dir, [a])).seq, 1);
  assert.deepEqual((await readLive(dir, NOW)).queued, ['aaaaaa']);
  assert.equal(await sendBatch(dir, [a]), null);
  assert.deepEqual((await sendBatch(dir, [a, b])).ids, ['aaaaaa', 'bbbbbb']);

  assert.deepEqual(await takeBatch(dir, NOW), ['aaaaaa', 'bbbbbb']);
  assert.deepEqual(await readLive(dir, NOW), { agent: 'working', queued: [], working: ['aaaaaa', 'bbbbbb'] });
  assert.equal(await takeBatch(dir, NOW), null);

  await beginWait(dir, NOW);
  assert.deepEqual(await readLive(dir, NOW), { agent: 'listening', queued: [], working: [] });

  const answered = thread('aaaaaa', 'one', { id: 'dddddd', note: 'done', by: 'agent' });
  assert.deepEqual(await readUnsent(dir, [answered, b]), []);
  const replied = thread('aaaaaa', 'one', { id: 'dddddd', note: 'done', by: 'agent' }, { id: 'eeeeee', note: 'not quite' });
  assert.deepEqual(await readUnsent(dir, [replied, b]), ['aaaaaa']);
  assert.deepEqual(await readUnsent(dir, [thread('aaaaaa', 'one, edited'), b]), ['aaaaaa']);
  assert.deepEqual((await sendBatch(dir, [replied, b])).ids, ['aaaaaa']);
});
