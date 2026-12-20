import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slotGroups } from '../src/lib/slots.ts';

const slot = (actId, process, roles, constraint = false) => ({
  slug: process.toLowerCase(),
  process,
  activity: actId,
  actId,
  roles,
  need: '',
  consumes: [],
  produces: [],
  constraint,
});

const ids = (groups) => groups.map((g) => [g.name, g.slots.map((s) => s.actId)]);

test('groups by process in first-seen order', () => {
  const slots = [slot('a', 'Feature', ['Reviewer']), slot('b', 'Bugfix', ['Engineer']), slot('c', 'Feature', ['Lead'])];
  assert.deepEqual(ids(slotGroups(slots, 'process')), [
    ['Feature', ['a', 'c']],
    ['Bugfix', ['b']],
  ]);
});

test('a slot with two roles sits under each', () => {
  const slots = [slot('a', 'Feature', ['Reviewer', 'Lead']), slot('b', 'Bugfix', ['Lead'])];
  assert.deepEqual(ids(slotGroups(slots, 'role')), [
    ['Reviewer', ['a']],
    ['Lead', ['a', 'b']],
  ]);
});

test('the slot on the constraint leads its group, the rest keep their order', () => {
  const slots = [slot('a', 'Feature', ['R']), slot('b', 'Feature', ['R']), slot('c', 'Feature', ['R'], true)];
  assert.deepEqual(ids(slotGroups(slots, 'process')), [['Feature', ['c', 'a', 'b']]]);
});

test('no slots, no groups', () => {
  assert.deepEqual(slotGroups([], 'role'), []);
});
