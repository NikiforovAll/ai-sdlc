import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupProcs, UNGROUPED } from '../src/lib/groups.ts';

const proc = (slug, group) => ({ slug, data: group ? { group } : {} });
const shape = (groups) => groups.map((g) => [g.name, g.procs.map((p) => p.slug)]);

test('no group anywhere is one unnamed list in the given order', () => {
  const procs = [proc('bugfix'), proc('feature')];
  assert.deepEqual(shape(groupProcs(procs)), [[null, ['bugfix', 'feature']]]);
});

test('groups sort by name and keep the order of their processes', () => {
  const procs = [proc('bugfix', 'Delivery'), proc('incident', 'Operations'), proc('feature', 'Delivery'), proc('audit', 'Assurance')];
  assert.deepEqual(shape(groupProcs(procs)), [
    ['Assurance', ['audit']],
    ['Delivery', ['bugfix', 'feature']],
    ['Operations', ['incident']],
  ]);
});

test('a process with no group goes last, under its own heading', () => {
  const procs = [proc('adhoc'), proc('incident', 'Operations')];
  assert.deepEqual(shape(groupProcs(procs)), [
    ['Operations', ['incident']],
    [UNGROUPED, ['adhoc']],
  ]);
});
