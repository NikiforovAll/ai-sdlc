import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { showAnchor } from '../bin/show.mjs';

const coverage = resolve(import.meta.dirname, '..', 'fixtures', 'coverage');

test('a note id whose chain no longer holds still shows the node and the note', async () => {
  const r = await showAnchor(coverage, 'b4e211');
  assert.equal(r.anchor, 'tool:t-full');
  assert.match(r.stale, /not used in activity:start/);
  assert.ok(r.notes.some((n) => n.id === 'b4e211'));
});

test('a note id whose chain holds shows the note in that chain', async () => {
  const r = await showAnchor(coverage, '367a2f');
  assert.equal(r.anchor, 'activity:start');
  assert.equal(r.stale, undefined);
  assert.deepEqual(r.notes.map((n) => n.id), ['367a2f']);
});

test('an --in the caller names is still a hard filter', async () => {
  await assert.rejects(showAnchor(coverage, 'tool:t-full', 'activity:start'), /not used in activity:start/);
  await assert.rejects(showAnchor(coverage, 'b4e211', 'activity:start'), /not used in activity:start/);
});
