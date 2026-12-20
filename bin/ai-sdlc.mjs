#!/usr/bin/env node
// The CLI layer — see `_plans/spec-cli-layer.md`.
//
//   ai-sdlc new    <team-dir> [--name <team name>]
//   ai-sdlc serve  <team-dir> [--port <n>] [--host]
//   ai-sdlc export <team-dir> [--out <file>] [--with-annotations]
//   ai-sdlc check  <team-dir>
//   ai-sdlc status <team-dir>
//   ai-sdlc show   <team-dir> <anchor-or-link> [--in <anchor>] [--json]
//   ai-sdlc annotations <team-dir> [--json] [--process <id>] [--since <date>] [--resolve <id>]
//   ai-sdlc annotate <team-dir> <anchor> "<text>" [--in <anchor>] [--by <name>] [--status question]
//   ai-sdlc annotate <team-dir> --reply-to <id> "<text>" [--by <name>]
//
// `<team-dir>` is required in all of them. No default and no cwd sniffing: the
// CLI is always explicit about what it renders, and `npm run dev` stays the
// repo's own entry point.
//
// `new` and `status` are the authoring layer — see `_plans/spec-authoring.md`.
// Neither asks a question: the interview lives in the `mapping-session` skill, because
// the model is a graph and a prompt sequence can only walk a list (D-AUTH-1).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const USAGE = `ai-sdlc — render a team's delivery process document

  ai-sdlc new    <team-dir> [--name <team name>]    write a skeleton team folder
  ai-sdlc serve  <team-dir> [--port <n>] [--host]   mapping-session surface, hot reload
  ai-sdlc export <team-dir> [--out <file>]          one self-contained HTML file
                 [--with-annotations]               keep the notes, to read in the file; without it they are left out
  ai-sdlc check  <team-dir>                         validate the YAML, print errors
  ai-sdlc status <team-dir>                         how far along the document is
  ai-sdlc show   <team-dir> <anchor-or-link>        where a node lives: file, line, the chain above it
                 [--in <anchor>] [--json]           an anchor is kind:id or team; a link is the page's own
  ai-sdlc example [--copy <dir>] [--path]           serve the worked example, copy it, or print its path
  ai-sdlc annotations <team-dir> [--json]           what readers flagged on the served page
                      [--process <id>]              only the notes stored in that process
                      [--since <date>]              only the notes written on or after that date
                      [--resolve <id>]              delete one that has been dealt with
                      [--wait] [--timeout <s>]      block until the page sends its notes, then print them as JSON
  ai-sdlc annotate <team-dir> <anchor> "<text>"     leave a note without the page
                   [--in <anchor>] [--by <name>]    --in names the activity or process a shared entry is used in
                   [--status question]              a note that waits for a person's answer
  ai-sdlc annotate <team-dir> --reply-to <id> "<text>"
                                                    answer a note; the reply goes when that note is resolved

<team-dir> holds team.yaml, one file per shared catalog, and processes/*.yaml.`;

function argsOrDie(config) {
  try {
    return parseArgs(config);
  } catch (err) {
    die(err.message);
  }
}

function die(message) {
  console.error(message);
  process.exit(1);
}

async function teamDirOf(positional) {
  if (!positional) die(`missing <team-dir>\n\n${USAGE}`);
  const dir = resolve(positional);
  const ok = await stat(join(dir, 'team.yaml')).then(
    (s) => s.isFile(),
    () => false
  );
  if (!ok) die(`"${dir}" is not a team folder — no team.yaml in it`);
  // The watcher compares the path it registered against the path Windows reports
  // for a change, so an 8.3 short name (`NIKIFO~1`) in the argument aborts the dev
  // server on the first edit. `realpath.native` is what expands it.
  return realpathSync.native(dir);
}

// Astro renders this package's components, with the team folder injected by
// environment — the content root is a variable, not the cwd (D-CLI-2).
function astro(args, teamDir, { root = PKG_ROOT, cwd, env = {} } = {}) {
  return new Promise((done, fail) => {
    const child = spawn(
      process.execPath,
      [join(PKG_ROOT, 'node_modules', 'astro', 'astro.js'), ...args, '--root', root],
      {
        cwd,
        stdio: 'inherit',
        env: { ...process.env, ...env, AISDLC_TEAM_DIR: teamDir },
      }
    );
    child.on('error', fail);
    child.on('exit', (code) => (code === 0 ? done() : fail(new Error(`astro exited ${code}`))));
  });
}

// `acme-delivery` → `Acme Delivery`. The folder name is the team id either way;
// this only supplies a readable `name:` when --name is not given.
const titleCase = (slug) =>
  slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');

// The skeleton is the smallest team the schema accepts and the renderer draws
// (D-AUTH-2): one role, one artifact, one stage, one open activity. It is not
// impressive, and that is the point — nothing on the page is a stranger's
// process for the team to argue with.
async function cmdNew(positionals, values) {
  if (!positionals[0]) die(`missing <team-dir>\n\n${USAGE}`);
  const dir = resolve(positionals[0]);

  const existing = await readdir(dir).catch(() => null);
  if (existing?.length) die(`"${dir}" already has files in it — new writes into an empty folder`);

  const name = values.name ?? titleCase(basename(dir));
  const templates = join(PKG_ROOT, 'templates');

  const team = (await readFile(join(templates, 'team.yaml'), 'utf8')).replace('name: New Team', `name: ${name}`);
  const artifacts = await readFile(join(templates, 'artifacts.yaml'), 'utf8');
  const process_ = await readFile(join(templates, 'processes', 'delivery.yaml'), 'utf8');

  await mkdir(join(dir, 'processes'), { recursive: true });
  await writeFile(join(dir, 'team.yaml'), team, 'utf8');
  await writeFile(join(dir, 'artifacts.yaml'), artifacts, 'utf8');
  await writeFile(join(dir, 'processes', 'delivery.yaml'), process_, 'utf8');

  const here = basename(dir);
  console.log(
    [
      `${here}/`,
      `  team.yaml                  ${name} — 1 role`,
      `  artifacts.yaml             1 artifact`,
      `  processes/delivery.yaml    1 stage, 1 activity, no tooling`,
      '',
      'next',
      `  ai-sdlc serve ${positionals[0]}      render it, and leave this running`,
      `  claude → /ai-sdlc:mapping-session    map the team into it while the page redraws`,
    ].join('\n')
  );
}

async function cmdStatus(positionals) {
  const teamDir = await teamDirOf(positionals[0]);
  const { describeTeam, reportStatus } = await import('./status.mjs');
  reportStatus(await describeTeam(teamDir));
}

// Astro keeps its content store in `<root>/.astro`, and that store holds one
// team — so two servers sharing this package as their root each overwrite the
// other's team on sync, and both pages end up rendering whichever folder synced
// last. Each team therefore gets a root of its own: an empty directory with a
// config that points `srcDir` back here, which is all a root has to be.
// Inside the package, not the temp dir: a root elsewhere on disk has no
// `node_modules` above it, and Vite resolves the package's own dependencies by
// walking up from the root.
const ROOTS = join(PKG_ROOT, '.aisdlc-roots');

async function serveRoot(teamDir) {
  const key = createHash('sha1').update(teamDir).digest('hex').slice(0, 8);
  const dir = join(ROOTS, `${basename(teamDir)}-${key}`);
  await mkdir(dir, { recursive: true });
  return ownRoot(dir);
}

async function ownRoot(dir) {
  // Same 8.3 short-name trap as the team folder: the watcher asserts on a path
  // that does not match the directory it registered, and `%TEMP%` is where
  // Windows still hands out `NIKIFO~1`.
  const root = realpathSync.native(dir);
  const url = (p) => JSON.stringify(pathToFileURL(join(PKG_ROOT, p)).href);
  await writeFile(
    join(root, 'astro.config.mjs'),
    [
      `import base from ${url('astro.config.mjs')};`,
      `export default { ...base, srcDir: ${JSON.stringify(join(PKG_ROOT, 'src'))} };`,
      '',
    ].join('\n'),
    'utf8'
  );
  return root;
}

async function cmdServe(positionals, values) {
  const teamDir = await teamDirOf(positionals[0]);
  const args = ['dev'];
  if (values.port) args.push('--port', String(values.port));
  if (values.host) args.push('--host');
  await astro(args, teamDir, { root: await serveRoot(teamDir) });
}

async function cmdExport(positionals, values) {
  const teamDir = await teamDirOf(positionals[0]);
  const out = resolve(values.out ?? `./${basename(teamDir)}.html`);

  // A static build writes its prerender bundle into `outDir` only when that sits
  // under the cwd, and into `<cwd>/.astro` otherwise — so the build runs from its
  // own root, or the bundle lands in the caller's folder.
  const exports = join(ROOTS, 'exports');
  await mkdir(exports, { recursive: true });
  const work = await ownRoot(await mkdtemp(join(exports, 'export-')));
  const dist = join(work, 'dist');
  try {
    const env = { AISDLC_EXPORT_NOTES: values['with-annotations'] ? '1' : '0' };
    await astro(['build'], teamDir, { root: work, cwd: work, env });
    const { inlineExport } = await import('./inline.mjs');
    const html = await inlineExport(dist);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, html, 'utf8');
    const kb = Math.round(Buffer.byteLength(html) / 1024);
    console.log(`\n${out}  ${kb}K — one file, opens from disk`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// The example ships inside the package, so a coach who has never cloned this
// repo can still read a finished document — and the `mapping-session` skill can point
// at one command instead of a path that only exists here. `--copy` is for the
// team that wants to edit it rather than read it; without it, this is `serve`
// against a folder the CLI already knows.
const EXAMPLE_DIR = join(PKG_ROOT, 'examples', 'reference');

async function cmdExample(positionals, values) {
  if (positionals[0]) die(`example takes no <team-dir> — it ships with ai-sdlc\n\n${USAGE}`);
  if (values.path && values.copy) die('example takes --path or --copy, not both');

  // `worked-example.md` cites the YAML by file name, and a reader who installed
  // the package rather than cloning the repo has no path to it.
  if (values.path) {
    console.log(await teamDirOf(EXAMPLE_DIR));
    return;
  }

  if (values.copy) {
    const dir = resolve(values.copy);
    const existing = await readdir(dir).catch(() => null);
    if (existing?.length) die(`"${dir}" already has files in it — copy writes into an empty folder`);
    await cp(EXAMPLE_DIR, dir, { recursive: true });
    console.log(`${dir}\n\nnext\n  ai-sdlc serve ${values.copy}      render it, and start editing`);
    return;
  }

  console.log(
    `${await teamDirOf(EXAMPLE_DIR)}\n  team.yaml, processes/*.yaml — the source of the page below\n`
  );
  // The example is the package's own folder and a public surface. A note written
  // into it would ship, so the page reads notes here and does not write them.
  process.env.AISDLC_NOTES = 'read-only';
  await cmdServe([EXAMPLE_DIR], values);
}

async function cmdCheck(positionals) {
  const teamDir = await teamDirOf(positionals[0]);
  const { checkTeam, reportProblems } = await import('./check.mjs');
  const { problems } = await checkTeam(teamDir);
  if (problems.length === 0) {
    console.log(`${teamDir} — schema ok`);
    return;
  }
  reportProblems(problems);
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}

const [command, ...rest] = process.argv.slice(2);
if (!command || command === '--help' || command === '-h') {
  console.log(USAGE);
  process.exit(command ? 0 : 1);
}

const { values, positionals } = argsOrDie({
  args: rest,
  allowPositionals: true,
  options: {
    port: { type: 'string' },
    host: { type: 'boolean' },
    out: { type: 'string' },
    name: { type: 'string' },
    copy: { type: 'string' },
    path: { type: 'boolean' },
    json: { type: 'boolean' },
    resolve: { type: 'string' },
    in: { type: 'string' },
    by: { type: 'string' },
    process: { type: 'string' },
    since: { type: 'string' },
    status: { type: 'string' },
    'reply-to': { type: 'string' },
    wait: { type: 'boolean' },
    timeout: { type: 'string' },
    'with-annotations': { type: 'boolean' },
  },
});

try {
  if (command === 'new') await cmdNew(positionals, values);
  else if (command === 'status') await cmdStatus(positionals);
  else if (command === 'serve') await cmdServe(positionals, values);
  else if (command === 'export') await cmdExport(positionals, values);
  else if (command === 'check') await cmdCheck(positionals);
  else if (command === 'example') await cmdExample(positionals, values);
  else if (command === 'show') {
    const { cmdShow } = await import('./show.mjs');
    await cmdShow(await teamDirOf(positionals[0]), positionals[1], values);
  } else if (command === 'annotate') {
    const { cmdAnnotate } = await import('./annotations.mjs');
    await cmdAnnotate(await teamDirOf(positionals[0]), positionals.slice(1), values);
  } else if (command === 'annotations') {
    const { cmdAnnotations } = await import('./annotations.mjs');
    await cmdAnnotations(await teamDirOf(positionals[0]), values);
  } else die(`unknown command "${command}"\n\n${USAGE}`);
} catch (err) {
  die(err.message);
}
