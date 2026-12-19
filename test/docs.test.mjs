import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');

test('CLAUDE.md names every named rule in DESIGN.md, and no other', async () => {
  const [design, claude] = await Promise.all([read('DESIGN.md'), read('CLAUDE.md')]);
  const stated = [...design.matchAll(/^\*\*The (.+?) Rule\.\*\*/gm)].map((m) => m[1]);
  const section = /^## Design invariants\r?\n([\s\S]*?)(?=^## )/m.exec(claude)?.[1] ?? '';
  const named = [...section.matchAll(/^- (.+?)\s*$/gm)].map((m) => m[1]);
  assert.ok(stated.length > 0, 'DESIGN.md states no named rule');
  assert.deepEqual(named, stated);
});

test('the package and the plugin carry one version', async () => {
  const [pkg, plugin] = (await Promise.all([read('package.json'), read('.claude-plugin/plugin.json')])).map(JSON.parse);
  assert.equal(plugin.version, pkg.version);
});
