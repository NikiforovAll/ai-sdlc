import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { checkTeam } from '../bin/check.mjs';
import { loadTeam } from '../src/lib/load.ts';

const TEAM = `name: T
version: "1"
roles:
  - id: dev
    name: Dev
`;
const ARTIFACTS = `artifacts:
  - id: change
    name: Change
`;
const PROCESS = `name: P
stages:
  - id: only
    name: Only
activities:
  - id: do-it
    name: Do It
    stage: only
    roles: [dev]
    produces: [change]
`;

async function folder(t, files) {
  const dir = await mkdtemp(join(tmpdir(), 'ai-sdlc-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(dir, name, '..'), { recursive: true });
    await writeFile(join(dir, name), text);
  }
  return dir;
}

const said = (problems) => problems.map((p) => `${basename(p.file)} ${p.path}: ${p.message}`);

for (const team of ['examples/reference', 'fixtures/coverage']) {
  test(`${team} passes check`, async () => {
    const { problems } = await checkTeam(team);
    assert.deepEqual(said(problems), []);
  });
}

test('a catalog in a file of its own merges into the team', async (t) => {
  const dir = await folder(t, { 'team.yaml': TEAM, 'artifacts.yaml': ARTIFACTS, 'processes/p.yaml': PROCESS });
  const { problems, docs, team, fileOf } = await checkTeam(dir);
  assert.deepEqual(said(problems), []);
  assert.deepEqual(docs.map((d) => d.id), ['p']);
  assert.equal(team.artifacts[0].id, 'change');
  assert.equal(basename(fileOf.artifacts), 'artifacts.yaml');
});

test('a catalog inline in team.yaml is the same document', async (t) => {
  const dir = await folder(t, { 'team.yaml': TEAM + ARTIFACTS });
  const { problems, data, fileOf } = await loadTeam(dir);
  assert.deepEqual(said(problems), []);
  assert.equal(data.artifacts[0].id, 'change');
  assert.equal(basename(fileOf.artifacts), 'team.yaml');
});

test('a catalog declared in both places is a problem', async (t) => {
  const dir = await folder(t, { 'team.yaml': TEAM + ARTIFACTS, 'artifacts.yaml': ARTIFACTS });
  const { problems } = await loadTeam(dir);
  assert.deepEqual(said(problems), ['artifacts.yaml artifacts: also declared in team.yaml — a catalog lives in one file']);
});

test('a catalog declared nowhere is addressed to team.yaml', async (t) => {
  const dir = await folder(t, { 'team.yaml': TEAM });
  const { problems } = await loadTeam(dir);
  assert.deepEqual(said(problems), ['team.yaml artifacts: declare it here or in artifacts.yaml']);
});

test('a catalog file without its own key is a problem, said once', async (t) => {
  const dir = await folder(t, { 'team.yaml': TEAM, 'artifacts.yaml': 'things: []\n' });
  const { problems } = await loadTeam(dir);
  assert.equal(problems.length, 1);
  assert.equal(basename(problems[0].file), 'artifacts.yaml');
  assert.match(problems[0].message, /no `artifacts:` key/);
});

test('a YAML file nothing reads is a problem', async (t) => {
  const dir = await folder(t, { 'team.yaml': TEAM + ARTIFACTS, 'tools.yml': 'tools: []\n' });
  const { problems } = await loadTeam(dir);
  assert.equal(problems.length, 1);
  assert.equal(basename(problems[0].file), 'tools.yml');
  assert.match(problems[0].message, /nothing reads this file/);
});

test('a team folder with no process files fails check', async (t) => {
  const dir = await folder(t, { 'team.yaml': TEAM + ARTIFACTS });
  const { problems } = await checkTeam(dir);
  assert.deepEqual(said(problems), ['processes : no processes/ directory']);
});

test('an id that is not kebab-case is addressed by file and path', async (t) => {
  const dir = await folder(t, {
    'team.yaml': TEAM + ARTIFACTS,
    'processes/p.yaml': PROCESS.replace('id: do-it', 'id: Do_It'),
  });
  const { problems } = await checkTeam(dir);
  assert.deepEqual(said(problems), ['p.yaml activities.0.id: ids are kebab-case']);
});
