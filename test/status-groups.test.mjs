import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { describeTeam } from '../bin/status.mjs';

const TEAM = `name: Groups
version: "0.1"
status: draft
roles:
  - id: engineer
    name: Engineer
`;

const PROCESS = `name: Delivery
stages:
  - id: build
    name: Build
activities:
  - id: filled-step
    name: Filled
    stage: build
    roles: [engineer]
    produces: [change]
    tooling: { level: manual }
  - id: open-step
    name: Open
    stage: build
    roles: [engineer]
    produces: [change]
    open: { need: a gap the team declared }
  - id: bare-step
    name: Bare
    stage: build
    roles: [engineer]
    produces: [change]
  - id: group-step
    name: Group
    stage: build
    roles: [engineer]
    produces: [change]
    activities:
      - id: child-filled
        name: Child filled
        roles: [engineer]
        produces: [change]
        tooling: { level: manual }
      - id: child-bare
        name: Child bare
        roles: [engineer]
        produces: [change]
`;

test('a step that only holds sub-steps counts as a group, not as unclaimed', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-sdlc-groups-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'processes'));
  await writeFile(join(dir, 'team.yaml'), TEAM);
  await writeFile(join(dir, 'processes', 'delivery.yaml'), PROCESS);

  const { counts } = await describeTeam(dir);

  assert.equal(counts.activities, 6);
  assert.equal(counts.filled, 2);
  assert.equal(counts.open, 1);
  assert.equal(counts.unclaimed, 2);
  assert.equal(counts.groups, 1);
  assert.equal(counts.filled + counts.open + counts.unclaimed + counts.groups, counts.activities);
});
