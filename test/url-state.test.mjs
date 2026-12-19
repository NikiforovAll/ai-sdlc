import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyToToken, parseHash, tokenToKey } from '../src/lib/url-state.ts';

const PAIRS = [
  ['process', '__process'],
  ['team', '__team'],
  ['open-slots', '__open'],
  ['open-slots-feature', 'open:feature'],
  ['tool-ci-workflows', 'tool:ci-workflows'],
  ['artifact-root-cause', 'artifact:root-cause'],
  ['role-reviewer', 'role:reviewer'],
  ['harness-claude-code', 'harness:claude-code'],
  ['event-pr-opened', 'event:pr-opened'],
  ['act-locate-cause', 'locate-cause'],
];

test('a focus token and its panel key convert both ways', () => {
  for (const [token, key] of PAIRS) {
    assert.equal(tokenToKey(token), key, `token ${token}`);
    assert.equal(keyToToken(key), token, `key ${key}`);
  }
});

test('an activity named like another kind keeps its own address', () => {
  assert.equal(keyToToken('role-lead'), 'act-role-lead');
  assert.equal(tokenToKey('act-role-lead'), 'role-lead');
});

test('a token with no known prefix names no panel', () => {
  assert.equal(tokenToKey('locate-cause'), null);
  assert.equal(tokenToKey(''), null);
});

test('a hash with no `=` is a focus token', () => {
  assert.deepEqual(parseHash('act-locate-cause'), { open: 'act-locate-cause' });
});

test('a keyed hash keeps only the known keys that have a value', () => {
  assert.deepEqual(parseHash('view=grid&role=reviewer&open=tool-ci-workflows&doc=bugfix&other=1&view2='), {
    doc: 'bugfix',
    view: 'grid',
    role: 'reviewer',
    open: 'tool-ci-workflows',
  });
  assert.deepEqual(parseHash('view='), {});
  assert.deepEqual(parseHash(''), {});
});
