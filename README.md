# ai-sdlc

**A composer of project delivery processes.** Write in YAML how a team delivers changes and where AI is utilized — activities, roles, artifacts, stages, tool fills, and the gaps the team has declared. `ai-sdlc` renders it into an interactive site: a flow swimlane, a stage×role grid, drill-down panels per activity and per role.

![The team document — masthead, stat strip, the process index, and the shared catalogs](assets/main.png)

> Status: prototype. The schema is still being firmed up; expect churn.

## Why

Teams describe their process in slides that go stale the day after the workshop. Here the process is a document under version control, the diagram is generated from it, and the parts nobody has solved yet — **open slots** — render as visible dashed gaps rather than quietly disappearing. The declared gaps are the roadmap.

## What it renders

The team document above is the index: every process, every catalog, and the counts that say how much of the model is filled in. Opening a process draws it as a swimlane — one lane per role, columns as topological steps, artifacts riding the arrows between activities. Dashed boxes are the open slots.

![A process as a flow swimlane — roles as lanes, steps as columns, artifacts on the edges](assets/process.png)

Every box opens a drill-down: what the activity consumes and produces, which tool fills it and at what rung of the delegation ladder, and what tooling is recommended where nothing is attached yet.

![The drill-down drawer for one activity, showing its artifacts, its fill, and the recommendations](assets/drawer.png)

## Install

Node.js >= 22.18.

```sh
git clone <this repo> ai-sdlc
cd ai-sdlc
npm install
npm link
```

`npm link` puts the `ai-sdlc` command on your PATH (via `package.json` `bin`), pointing at this clone — a `git pull` updates the command in place:

```sh
ai-sdlc --help
```

## Quick start

```sh
# 1. write a skeleton team folder anywhere on disk
ai-sdlc new ~/teams/acme --name "Acme Delivery"

# 2. render it, and leave this running
ai-sdlc serve ~/teams/acme

# 3. edit the YAML — the page hot-reloads beside you
```

To see a filled-in example instead, render the reference team that ships with the repo:

```sh
npm run dev        # serves examples/reference at http://localhost:4321
```

## Commands

| Command | What it does |
| --- | --- |
| `ai-sdlc new <team-dir> [--name <name>]` | Write a skeleton team folder — the smallest document the schema accepts and the renderer draws |
| `ai-sdlc serve <team-dir> [--port <n>] [--host]` | The mapping-session surface: dev server with hot reload on YAML edits |
| `ai-sdlc export <team-dir> [--out <file>] [--with-annotations]` | One self-contained HTML file that opens from disk — no server, no assets. The notes are left out unless `--with-annotations` keeps them, to read in the file |
| `ai-sdlc check <team-dir>` | Validate the YAML against the schema. Exits non-zero on problems |
| `ai-sdlc status <team-dir>` | Inventory how complete the document is. Always exits 0 |
| `ai-sdlc show <team-dir> <anchor-or-link> [--in <anchor>] [--json]` | Where a node lives: the file, the line, the YAML, and the activities that use it. Takes an anchor (`activity:write-spec`, `team`) or a link copied from the served page |
| `ai-sdlc example [--copy <dir>] [--path]` | Serve the worked example that ships with the package, copy it to edit, or print the folder it lives in |
| `ai-sdlc annotations <team-dir> [--json] [--process <id>] [--since <date>] [--resolve <id>]` | List what readers flagged on the served page, grouped by process, or delete one that has been dealt with. `--process` and `--since` keep a subset |
| `ai-sdlc annotations <team-dir> --wait [--timeout <s>]` | Block until the page sends its notes with SEND, then print them as JSON and exit. For an agent that runs it in the background; the default timeout is 600 seconds |
| `ai-sdlc annotate <team-dir> <anchor> "<text>" [--in <anchor>] [--by <name>] [--status question]` | Leave a note without the page. `--in` names the activity or process a shared entry is used in |
| `ai-sdlc annotate <team-dir> --reply-to <id> "<text>" [--by <name>]` | Answer a note. The reply sits beside that note and is deleted when the note is resolved |

`<team-dir>` is required everywhere — there is no default and no cwd sniffing. The folder name is the team id; each file name under `processes/` is that process id.

## Annotations

A reader who disagrees with the document says so on the page. On a served page press `a` — or click ANNOTATE in the masthead, beside the repo mark — then click the thing that is wrong and write a sentence. While the mode is on the viewport is ringed in green, so a click never means something the reader did not expect. The note is anchored to the model id underneath the click — an activity, a tool, a role — so it survives a re-render and an edit that moves the node. A note about a whole process, or the whole team, goes on the title in the masthead. A click on empty space does nothing, so every note sits beside the thing it is about.

The composer names the whole chain the click sat inside — `feature → write-spec → spec-interview` — with the nearest step chosen. A tool is drawn under every activity that uses it, so a note about it is usually a note about one of them: click a step to move the anchor up, and the rest is the note's `context`, which `ai-sdlc annotations` prints under the note.

Arming the mode marks every node that already carries a note. Click one and its thread opens beside the node: every note on it in the order it was written, each line saying who wrote it and when, with an empty box under the last line. `REPLY` (`ANSWER` on a question from an agent) adds your line to the thread; `edit` on a line of your own puts it in the box to rewrite in place; `+ NEW NOTE` starts a separate note on the same node. A note and its replies count as one, and resolving the note deletes its replies.

The ANNOTATE switch shows how many notes the folder holds, whether or not the mode is on. With the mode on, the bar in the bottom-left corner says where they are, `2 notes here · 1 in feature`, and NEXT opens them one at a time. After the last note on a page the button becomes GO TO, and it opens the next document that has notes with the mode still on.

Each note lands in the YAML, in an `annotations:` list on the node it is about, so one file holds a node and everything said about it. A note about one activity's use of a shared entry sits on the activity and names the entry in `about:`. No figure draws the list, and the export leaves it out unless you pass `--with-annotations`. `ai-sdlc annotations <team-dir>` prints what is waiting and `--resolve <id>` deletes one that has been folded into the document — the YAML is the record, so a note whose change is already made is noise.

Draining that inbox is the `skills/sdlc-annotate/` skill's job: it reads the notes, shows one plan for all of them and asks its questions in a single round before it edits, folds each one into the YAML — reading `context` to tell a note about a tool from a note about one activity's use of it — and resolves only the ones it landed, leaving open whatever needs a decision the note does not contain.

```sh
# in Claude Code, after a reading session
/ai-sdlc:sdlc-annotate ~/teams/acme
```

The same skill can stay on the line. Ask it to run live and it waits on `ai-sdlc annotations <team-dir> --wait`; the bar then says `AGENT LISTENING`. Write your notes, press `SEND 3 →`, and the agent takes the notes you wrote, edited or replied to since the last send as one batch, edits the YAML and waits again. The button shows only while there is something new to send. The page reloads on each edit. A node whose thread ends on the agent's word shows `↩` beside its note count. A note the agent cannot settle comes back as a question on the node, and `↩ ANSWER` then SEND continues the exchange. SEND with no agent on the line keeps the batch for the next one that waits.

Annotations are written on `serve` only. The exported file has no server to write to, so by default it carries no annotation layer. `ai-sdlc export <team-dir> --with-annotations` keeps the notes in the file: the ANNOTATE switch, the counts and NEXT work as on a served page, and the file has no way to write, edit, reply or SEND. `ai-sdlc example` shows notes but does not save them. `check` validates the shape of a note, that its id is used once, and that it sits on a node that takes notes. `status` counts the open notes and lists any whose `about:` names nothing.

`check` and `status` answer different questions and only `check` is a gate. `check` is schema-only. An id that an activity references but no catalog defines is schema-legal, so `check` passes it — `status` is what reports it.

## The team folder

```
acme/
  team.yaml                 who the team is, and the roles every figure is drawn along
  artifacts.yaml            one shelf per file — the joints every arrow is derived from
  harnesses.yaml            the runtimes the team has
  tools.yaml                the concrete things inside them, named so activities can use them
  events.yaml               the recurring moments a recommendation can hang on
  processes/
    delivery.yaml           stages, activities, tooling fills, the ① constraint
    bugfix.yaml             a second process, same team, same catalogs
```

A catalog file may also be written inline in `team.yaml` under the same key, which is the shorter form for a document with four artifacts and no tools yet. Never both: `check` fails a shelf declared twice rather than pick one.

An activity is the atomic unit:

```yaml
- id: write-spec
  name: Write Spec
  stage: define
  roles: [lead]
  produces: [spec]
  why: Work without a written intent gets re-litigated at review time.
  tooling:
    tool: spec-interview
    level: assisted
```

Three states an activity can be in, and they render differently on purpose:

- **Filled** — `tooling: {tool, level}`. Capability attached to work, at a stated rung of the delegation ladder (`manual` → `assisted` → `delegated-review` → `gated-autonomous`).
- **Open slot** — `open: {need}`. A gap the team has declared, plus what would fill it. Draws dashed.
- **Unclaimed** — neither. Work the team does itself and has asked for nothing on. Draws plain, and is not a gap.

## Authoring a team

A document is meant to be written *live*, in a mapping session: editor and browser side by side, the team talking, the page redrawing as their sentences become YAML. The `skills/mapping-session/` skill conducts that interview — it translates the team's own words into the model, so nobody has to learn the schema before speaking. It reads the vocabulary from `skills/sdlc-ontology/`, the base skill both authoring skills share.

This repository is also a Claude Code plugin marketplace holding all four skills:

```sh
claude plugin marketplace add NikiforovAll/ai-sdlc
claude plugin install ai-sdlc@ai-sdlc
```

Installed that way the skills are namespaced — `/ai-sdlc:mapping-session`, `/ai-sdlc:auto-mine-repo`, `/ai-sdlc:sdlc-annotate`.

For any other agent, the [skills](https://github.com/vercel-labs/skills) CLI reads the same `skills/` folder:

```sh
npx skills add NikiforovAll/ai-sdlc            # this project only
npx skills add NikiforovAll/ai-sdlc --global   # every project
```

`-a`/`--agent` picks the agent when you have more than one, `npx skills list` shows what is installed, and `npx skills update` pulls later revisions.

Either way the skills drive the `ai-sdlc` CLI, which is a separate install — see [Install](#install).

Then, with a team folder and the renderer up:

```sh
ai-sdlc new ~/teams/acme
ai-sdlc serve ~/teams/acme      # put this on the shared screen
# then, in Claude Code: /ai-sdlc:mapping-session ~/teams/acme
```

### Autocomplete while you type

Every file `ai-sdlc new` writes opens with a line naming its JSON Schema:

```yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/NikiforovAll/ai-sdlc/main/schemas/team.schema.json
```

With the [`redhat.vscode-yaml`](https://marketplace.visualstudio.com/items?itemName=redhat.vscode-yaml) extension installed, that gives you completion on every field, hover documentation for the ones worth explaining — the five delegation levels especially — and a squiggle under a misspelt key, which matters most when you are typing in front of the team. The schemas are generated from the same zod contract the CLI validates against, so they cannot describe a different document than `ai-sdlc check` accepts.

They describe **one file at a time**, which is all JSON Schema can see. An id that names a role or tool no catalog declares is still `ai-sdlc status`'s job to catch. `schemas/README.md` has the full boundary, and the modeline for a catalog file you add by hand.

### When the process is already written down

Some repositories describe their own delivery process — an agentic bundle names its skills, its agents, its gates and the artifacts they pass. There is nothing to interview: the `skills/auto-mine-repo/` skill reads that package unattended and writes the YAML from it, then hands the folder to `mapping-session` so a team can cut what does not apply to them.

```sh
# in Claude Code, pointed at the package you want read
/ai-sdlc:auto-mine-repo ~/src/some-bundle --into ~/teams/some-bundle
```

It stops once, for the three calls the source cannot settle — how many documents, how the processes are cut, how fine the artifacts are — and finishes without stopping again. A mined document says so in its own masthead — `status: draft` — because it describes a package until a team has confirmed it. Its roles are inferred, its open slots are quoted from the package's own roadmap, and nothing is filled that the source did not state.

## The model

`docs/ontology/` walks the vocabulary in dependency order — each layer only uses terms defined before it. It is a reference for maintaining a document, not a prerequisite for writing one.

| Layer | Concepts |
| --- | --- |
| [01 — Process spine](docs/ontology/01-process-spine.md) | Team, Process, Role, Stage, Activity, Artifact |
| [02 — Derived structure](docs/ontology/02-derived-structure.md) | Edge, Handoff, ordinal order, ① Constraint |
| [03 — Capability fills](docs/ontology/03-capability-fills.md) | Harness, Tool, Fill, Level ladder, Open slot |
| [04 — Recommendations & events](docs/ontology/04-recommendations-and-events.md) | Recommendation, Event |
| [05 — Recursion](docs/ontology/05-recursion.md) | Sub-activity, Sub-process |

Two properties worth stating up front, because they rule out a whole class of expectations:

- **Document, not timeline.** Sequence is ordinal — a topological sort of artifact edges. No durations, no calendar, no lead-time metrics.
- **Forward-only DAG.** Rework and back-edges are never drawn. Every reader already assumes them, so drawing them costs ink and buys nothing.

## Development

```sh
npm run dev        # reference team, hot reload
npm run build      # the gate
npm run check      # validate the reference team's YAML
npm run export     # reference team → _exports/reference.html

npm run dev:coverage     # the coverage fixture, hot reload
npm run check:coverage   # validate it
```

There is no test suite and no linter. `npx astro build` is the gate: a clean build reporting the expected page count is the evidence a change holds.

Two teams ship with the repo. `examples/reference` is the realistic document a reader is meant to learn from — it lives inside the package, which is what makes `ai-sdlc example` work on a machine that never cloned this repo. `fixtures/coverage` is the opposite: every schema field present once, every optional field absent once, so a rendering branch that `reference` happens not to reach is still drawn somewhere. A new schema field belongs in `fixtures/coverage` the same commit it enters `schema.ts`.

## Design documents

| Document | Read it before |
| --- | --- |
| [`PRODUCT.md`](PRODUCT.md) | changing what the product does, who it serves, or its scope |
| [`DESIGN.md`](DESIGN.md) | changing anything visual |
