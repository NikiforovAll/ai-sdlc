import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brokenRefs, referencesOf, walkActivities } from '../src/lib/refs.ts';

const team = {
  roles: [{ id: 'engineer' }],
  artifacts: [{ id: 'spec' }],
  harnesses: [{ id: 'cli' }],
  events: [{ id: 'pr-opened' }],
  tools: [{ id: 'planner', harness: 'cli' }],
};

const process = (activities, more = {}) => ({ slug: 'feature', data: { activities, ...more } });

test('a document whose every id is in a catalog has no broken reference', () => {
  const doc = process([
    { id: 'plan', roles: ['engineer'], consumes: ['spec'], produces: ['spec'], tooling: { tool: 'planner' }, recommends: [{ tool: 'planner', event: 'pr-opened' }] },
  ]);
  assert.deepEqual(brokenRefs(team, [doc]), []);
});

test('an id no catalog defines is named with the activity and process that wrote it', () => {
  const doc = process([{ id: 'plan', roles: ['ghost'], consumes: ['crash-dump'], produces: [], recommends: [{ tool: 'planner', event: 'never' }] }]);
  assert.deepEqual(brokenRefs(team, [doc]), [
    { anchor: 'role:ghost', process: 'feature', activity: 'plan' },
    { anchor: 'artifact:crash-dump', process: 'feature', activity: 'plan' },
    { anchor: 'event:never', process: 'feature', activity: 'plan' },
  ]);
});

test('a sub-activity is read like its parent', () => {
  const doc = process([{ id: 'plan', roles: ['engineer'], activities: [{ id: 'split', roles: ['engineer'], consumes: ['lost'] }] }]);
  assert.deepEqual(brokenRefs(team, [doc]), [{ anchor: 'artifact:lost', process: 'feature', activity: 'split' }]);
});

test('the constraint and a tool harness are references too', () => {
  const broken = brokenRefs({ ...team, tools: [{ id: 'planner', harness: 'gone' }] }, [process([], { constraint: { artifact: 'lost' } })]);
  assert.deepEqual(broken, [{ anchor: 'harness:gone' }, { anchor: 'artifact:lost', process: 'feature' }]);
});

test('a document that is not yet valid is read without a throw', () => {
  assert.deepEqual(brokenRefs({}, [process(null), process([null, 'x', { roles: 'engineer' }])]), []);
  assert.deepEqual(walkActivities(null), []);
  assert.deepEqual([...referencesOf({}, 'activities.0')], []);
});
