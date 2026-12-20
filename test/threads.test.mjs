import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { awaitsReader, threadsOf } from '../src/lib/anchor.ts';
import { filterAnnotations, readAnnotations, resolveAnnotation, writeAnnotation } from '../src/lib/annotations.ts';

const note = (id, replyTo, created = '2026-01-10T09:00:00.000Z') => ({ id, anchor: 'activity:a', created, note: 'n', ...(replyTo ? { replyTo } : {}) });
const shape = (threads) => threads.map((t) => [t.root.id, ...t.replies.map((r) => r.id)]);

test('a note and its replies are one thread, in the order they were read', () => {
  assert.deepEqual(shape(threadsOf([note('q00001'), note('n00001'), note('r00001', 'q00001'), note('r00002', 'q00001')])), [
    ['q00001', 'r00001', 'r00002'],
    ['n00001'],
  ]);
});

test('a reply to a reply joins the thread of the first note', () => {
  assert.deepEqual(shape(threadsOf([note('q00001'), note('r00001', 'q00001'), note('r00002', 'r00001')])), [['q00001', 'r00001', 'r00002']]);
});

test('a reply whose note is gone heads its own thread', () => {
  assert.deepEqual(shape(threadsOf([note('r00001', 'gone00')])), [['r00001']]);
});

test('replies that name each other are both kept', () => {
  const ids = shape(threadsOf([note('a00001', 'b00001'), note('b00001', 'a00001')])).flat().sort();
  assert.deepEqual(ids, ['a00001', 'b00001']);
});

test('a filter keeps a whole thread when one note in it passes', () => {
  const notes = [note('q00001'), note('n00001'), note('r00001', 'q00001', '2026-02-01T09:00:00.000Z')];
  assert.deepEqual(filterAnnotations(notes, { since: '2026-01-20' }).map((a) => a.id), ['q00001', 'r00001']);
});

test('a reply lands beside its note, and resolving the note deletes both', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ai-sdlc-threads-'));
  try {
    cpSync('fixtures/coverage', dir, { recursive: true });
    const file = join(dir, 'processes', 'main.yaml');
    const before = readFileSync(file, 'utf8');

    const asked = await writeAnnotation(dir, { anchor: 'tool:t-full', context: ['process:main', 'activity:start'], note: 'Which one?', status: 'question' });
    const reply = await writeAnnotation(dir, { replyTo: asked.id, note: 'This one.' });
    const second = await writeAnnotation(dir, { replyTo: reply.id, note: 'Agreed.' });
    assert.equal(second.replyTo, asked.id);
    for (const key of ['anchor', 'host', 'file']) assert.equal(reply[key], asked[key]);

    assert.equal(await resolveAnnotation(dir, 'zzzzzz'), 0);
    assert.equal(await resolveAnnotation(dir, second.id), 1);
    assert.equal(await resolveAnnotation(dir, asked.id), 2);
    assert.equal(readFileSync(file, 'utf8'), before);
    assert.ok(!(await readAnnotations(dir)).annotations.some((a) => a.id === reply.id));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a thread that ends on an agent note waits for the reader', () => {
  const mine = { id: 'n00001' };
  const theirs = { id: 'r00001', by: 'agent' };
  assert.equal(awaitsReader({ root: mine, replies: [] }), false);
  assert.equal(awaitsReader({ root: mine, replies: [theirs] }), true);
  assert.equal(awaitsReader({ root: theirs, replies: [] }), true);
  assert.equal(awaitsReader({ root: theirs, replies: [mine] }), false);
});
