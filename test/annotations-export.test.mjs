import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportedNotes, notesKept } from '../src/lib/annotations.ts';

test('a build keeps the notes only when the export asks for them', () => {
  assert.equal(notesKept({}), false);
  assert.equal(notesKept({ AISDLC_EXPORT_NOTES: '0' }), false);
  assert.equal(notesKept({ AISDLC_EXPORT_NOTES: '1' }), true);
});

test('an exported note carries no path on the machine that built it', () => {
  const note = {
    id: 'aaaaa1',
    anchor: 'tool:t',
    context: ['process:feature', 'activity:a'],
    created: '2026-01-10T09:00:00.000Z',
    note: 'n',
    replyTo: 'aaaaa0',
    host: 'activity:a',
    process: 'feature',
    file: 'C:\\team\\processes\\feature.yaml',
    line: 12,
  };
  const [out] = exportedNotes([note]);
  assert.equal(out.file, undefined);
  assert.equal(out.line, undefined);
  const { file, line, ...rest } = note;
  assert.deepEqual(out, rest);
});
