import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterAnnotations } from '../src/lib/annotations.ts';

const note = (id, created, process) => ({ id, anchor: 'activity:a', created, note: 'n', ...(process ? { process } : {}) });

const notes = [
  note('aaaaa1', '2026-01-10T09:00:00.000Z', 'feature'),
  note('aaaaa2', '2026-01-15T00:00:00.000Z', 'feature'),
  note('aaaaa3', '2026-01-20T09:00:00.000Z', 'bugfix'),
  note('aaaaa4', '2026-01-20T09:00:00.000Z'),
];

const ids = (list) => list.map((a) => a.id);

test('no filter keeps every note', () => {
  assert.deepEqual(ids(filterAnnotations(notes, {})), ['aaaaa1', 'aaaaa2', 'aaaaa3', 'aaaaa4']);
});

test('a process keeps the notes its file holds, and no note on a shared entry', () => {
  assert.deepEqual(ids(filterAnnotations(notes, { process: 'feature' })), ['aaaaa1', 'aaaaa2']);
});

test('a process is named with or without its prefix', () => {
  assert.deepEqual(ids(filterAnnotations(notes, { process: 'process:bugfix' })), ['aaaaa3']);
});

test('since keeps a note written on that date', () => {
  assert.deepEqual(ids(filterAnnotations(notes, { since: '2026-01-15' })), ['aaaaa2', 'aaaaa3', 'aaaaa4']);
});

test('the two filters hold together', () => {
  assert.deepEqual(ids(filterAnnotations(notes, { process: 'feature', since: '2026-01-11' })), ['aaaaa2']);
});

test('a note with an unreadable date is left out of a dated list', () => {
  assert.deepEqual(ids(filterAnnotations([note('aaaaa5', 'x', 'feature')], { since: '2026-01-01' })), []);
});

test('since that is not a date is refused', () => {
  assert.throws(() => filterAnnotations(notes, { since: 'last week' }), /not a date/);
});
