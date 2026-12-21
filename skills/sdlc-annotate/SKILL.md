---
name: sdlc-annotate
description: Drain the annotation inbox — read what readers flagged on a served ai-sdlc page, fold each note into the team YAML, and resolve the ones you landed. Also the live run, where the coach presses SEND on the page and you wait on `ai-sdlc annotations <dir> --wait`, and agent replies and questions to a note, written with `ai-sdlc annotate <dir> --reply-to <id> "<text>" --by agent`.
disable-model-invocation: true
---

# sdlc-annotate

A reader disagreed with the document and said so on the page. Their notes are waiting in the YAML itself, each in the `annotations:` list of the node it is about. You are the other end of that: read the **inbox** and **drain** it into the YAML.

The inbox is not an archive. A note exists to be consumed — folded into the document, then deleted — because the YAML is the record and a note whose change is already made is noise that buries the open ones. A run that ends with the inbox as full as it started has done nothing, whatever else it produced.

One rule holds the whole run together: **resolve only what you landed.** A note you wrote into the YAML is dealt with, so delete it. A note you did not — because it needs a decision that is not yours — stays open and goes in the report. Never delete a note you merely disagree with: the reader is a person who was looking at the page, and deleting their sentence is how their objection disappears without anyone answering it.

## Before the first note

1. **Know which folder you are draining.** It is the argument, or ask. Nothing here sniffs the cwd.
2. **Read the inbox whole**: `ai-sdlc annotations <dir> --json`. When the coach names a subset, add `--process <id>` for the notes stored in that process, or `--since <date>` for the notes written on or after that date. Each entry carries `process`; it is absent on a note that sits on the team or on a shared entry itself. Triage those as their own group, because a change to a shared entry reaches every process that uses it. Read all of it before editing anything — two notes on the same activity are usually one change, and applying them one at a time writes the second over the first.
3. **Report the `problems` array.** Those are `annotations:` entries that could not be read as notes. Leave the sentence as it is: a hand-edited entry belongs to whoever edited it, and a silent skip loses it. Repair the shape only when `ai-sdlc check <dir>` fails on the entry and so blocks every other note, and say in the report what you changed.
4. **Know the entry in the YAML.** `{ id, created, text, about?, by?, status?, reply-to? }`. The JSON key `note` is the YAML key `text`, and `replyTo` is `reply-to`. Each JSON entry also carries `file`, `line` and `host`, the node the entry sits on. `about` names a shared entry when the note is about one use of it. `status: question` marks a note that waits for a person. `reply-to` holds the id of the note this entry answers: the two are one **thread**, the list prints the reply under its note with `↳`, and every count is a count of threads.
5. **Keep every `annotations:` list on its node while you edit.** When you rewrite, move or rename a node, carry its list along. Before you delete or replace a node, run `ai-sdlc show <dir> <anchor>` and hand back every note it lists. A node you create starts with no list: a note id is unique in the folder, and `check` fails on a copy. Remove an entry only with `ai-sdlc annotations <dir> --resolve <id>`.
6. **Count the notes**: the `annotations` row of `ai-sdlc status <dir>`. At the end of the run that count is the first count minus the threads you resolved.
7. **Read the `sdlc-ontology` skill**, and its `references/ontology-cheatsheet.md`. Every edit you are about to make is schema-shaped, and the cheatsheet is the reference you consult all run.

Done when you can name every open note, its anchor, and the file the anchor lives in.

## Read the note where the reader stood

Each record is `id`, `anchor`, optional `context`, `created`, and the prose.

The **anchor** is the address — `kind:id`, or bare `team`:

| Anchor | Where it lives |
| --- | --- |
| `process:<id>` | `processes/<id>.yaml` — the file, its stages, its `constraint:` |
| `activity:<id>` | the activity with that id in a process file, possibly nested inside another activity's `activities:` |
| `role:` `artifact:` `tool:` `harness:` `event:` | one entry in a shared catalog — its own file (`tools.yaml`, `artifacts.yaml`, …) when the team has one, otherwise that key inline in `team.yaml` |
| `team` | `team.yaml`'s own fields. The reader clicked nothing in particular, so the note is about the document |

The **context** is the chain above the anchor, outermost first — where the reader was standing when they wrote. It is context, not address: the anchor is the record, and it stays the record even if the chain no longer holds after an edit. Read the chain to *choose between readings*, never to override the anchor.

That distinction is the whole reason the chain exists, and it decides most notes on a shared catalog entry. A tool is drawn under every activity that fills with it, so:

- `tool:ci-workflows`, no context — the catalog entry itself. *"this is really two tools"* edits `tools.yaml`.
- `tool:ci-workflows`, context `feature → run-the-checks` — the reader was looking at one activity's use of it. *"this doesn't run here yet"* is a `tooling:` change on `run-the-checks`, and touching `tools.yaml` would be wrong for the other three activities that use it correctly.

When the prose and the chain disagree about which of the two it is, the prose wins — the chain records the click, the sentence records the intent.

## Triage, then ask once

Edit nothing yet. Put every note in one pile and show the coach the whole plan as one table: id, anchor, pile, and the edit or the question.

| Pile | The note | The plan row says |
| --- | --- | --- |
| `land` | states the change, and the document has a field for it | the file and the field you will write |
| `decide` | one answer from the coach would settle it | the question, and the readings to choose between |
| `hand back` | needs the team, or names a node that is gone | who can settle it |

Notes on the same node share a row, because they are usually one change.

Then ask every `decide` question in a single round, with AskUserQuestion when you have it. An answered note moves to `land`. An unanswered one moves to `hand back`, and you can leave it as a question note (see *Two ways to ask*). The coach's answer settles a choice between readings the note already allows. A fact the note does not contain still has to come from the team.

Done when every note has a pile, the coach has seen the table, and no `decide` row is left.

## The loop

One `land` note at a time: **locate → decide → edit → verify → resolve.**

**Locate.** Run `ai-sdlc show <dir> <anchor> --json`, with `--in <the last step of the context>` when the note has one. It returns the file, the line, the node, and for a catalog entry every activity that uses it. An error means the node was renamed or deleted, or the chain no longer holds. Hand that note back rather than guessing which node replaced it.

**Decide what kind of change the sentence is.** Most notes are one of three, and they land in different places:

| The note says | You write |
| --- | --- |
| a fact about the process is wrong or missing | the field that carries it — `roles:`, `consumes:`, `produces:`, `stage:`, a new catalog entry |
| the reason is wrong, or absent | `why:`, in the reader's words where they gave you words |
| this is not how the tooling actually is | `tooling:` on the activity, or `open:`/`need:`, or neither — see below |

The tooling row is the one to slow down on. An activity is filled, **open**, or **unclaimed**, and a note can move it between them. *"we don't actually use that here"* removes the fill — but whether the activity then becomes open or unclaimed depends on whether anyone wants something there, and the note usually does not say. That is a hand-back, not a coin flip: writing `open:` invents a request the team never made, and the gap between blueprinted and filled is the most honest signal the document produces.

**Edit** with the Edit tool, in the team folder — never in this repository. Keep the reader's vocabulary when they gave you a sentence; a `why:` you paraphrase into house style stops being the argument they made.

**Verify** before you resolve. `ai-sdlc check <dir>` is the schema gate and exits non-zero. Then `ai-sdlc status <dir>`: an id you referenced but never added to a catalog is schema-legal, so `check` passes it and the only symptom is an arrow that never draws. Fix every dangling id you introduced before moving to the next note.

**Resolve**: `ai-sdlc annotations <dir> --resolve <id>`. Only now, and only for a note whose change is in the YAML and passing both commands.

Done when every note in the inbox has been either resolved or explicitly handed back.

## Hand a note back rather than guessing

Leave the note open, and say why in the report, when:

- the change needs a decision the coach did not settle in triage — open versus unclaimed, whether a tool is a fill or a recommendation, which of two contradictory notes on the same node is right;
- the anchor names a node that no longer exists;
- the note is a question rather than a correction, or it disputes something the document says deliberately;
- landing it would mean inventing a fact the note does not contain — a role's name, an artifact nobody mentioned, a `why:` in your own voice.

### Two ways to ask

Both are allowed. The default order is the chat first, then a note for what the chat did not settle.

- **In the chat**, during triage, while the coach is there. This is the `decide` round. The answer moves the note to `land` in the same pass.
- **As a question note** on the node, for a question nobody answered, so it outlives the session: `ai-sdlc annotate <dir> <anchor> "<question>" [--in <anchor>] --by agent --status question`. Write one question per note, and name the note id it is about. The reader's note stays open beside it.

The person answers a question note on the page: open the node in annotate mode, write under the thread and press `ANSWER`. The answer is saved as a reply, an entry whose `reply-to` is the question's id. From a terminal the same reply is `ai-sdlc annotate <dir> --reply-to <id> "<text>"`. You can reply to a reader's note the same way, with `--by agent`, when one sentence back settles it.

On the next pass, a note with `by: agent` and `status: question` is yours, not a correction to land. Its replies are the answer. A person who did not use `ANSWER` may have left the answer in another note on the node or in the question's own text, so read those too. With an answer: land the change, then resolve the question note and the note that raised it. Resolving a note deletes its replies with it, so resolve a thread only when every reply in it is landed. With no answer: leave all of them, and list the question under **Handed back** again.

A handed-back note is not a failure of the run. It is the run doing the one thing an inbox is for: surfacing what needs a person.

## Live: stay on the line

When the coach asks for a **live** run, the page sends the work and you wait for it. The coach writes notes on the served page and presses SEND; the bar there shows `AGENT LISTENING` while your wait runs.

1. Run `ai-sdlc annotations <dir> --wait` as a **background task**, with no short timeout. The exit of that command wakes you. When your harness cannot wake you on a background exit, run it in the foreground with `--timeout <s>` below your shell's own limit.
2. Read the JSON it printed.
   - `"type": "send"`: `annotations` holds the batch: every entry of each thread the coach wrote in, edited or replied to since the last SEND. `threads` counts the threads. A thread you only replied to stays out until the coach writes in it again. A question of yours comes back once the coach replies to it: that reply is an answer, so land it as *Two ways to ask* says. When a note asks for no change, reply to it (`--reply-to <id> --by agent`) and leave it open for the coach to read. Run the loop above on the batch. Skip the plan table and the `decide` round: the coach is on the page, not in the chat. A note that needs a decision gets a question note (`--by agent --status question`), because the page puts `↩ ANSWER` on a question. The coach answers and sends again.
   - `"type": "timeout"`: nothing was sent. Go to step 3.
3. Start the wait again at once. The page shows the batch as picked up until you do, and `NO AGENT` when no wait runs. A question of yours that nobody answered yet does not change this: keep waiting, and the answer comes in a later batch.

The coach writes to the same files while you work, so read a file again before each edit. The coach can also delete a note from the page: a note that is gone before you land it was withdrawn, so skip it and do not report it as a failure. Land the edit before you resolve anything: resolving a question deletes the reply that holds the answer. Each landed note still passes `check` and `status` before you resolve it: the page reloads on every YAML edit, and the coach reads the result there. When a landed change makes other prose in the document false, leave that prose and put a question note on the node that holds it. Keep the chat short while live, one line per batch.

Done when the coach says in the chat to stop. Then stop the background wait and give the report below for the whole run.

## Ending

Report, in this order:

1. **Landed** — one line per note: the id, the file you edited, and what changed. This is what the coach reviews before committing, and `git diff` in the team folder is its evidence.
2. **Handed back** — one line per note: the id, the sentence, and the decision it is waiting on. Say who can settle it.
3. **Unreadable** — the `problems` entries, verbatim.
4. **The state of the document** — the `ai-sdlc status <dir>` counts after the last edit.

Then say plainly that the edits are uncommitted and each resolved note is gone from its `annotations:` list, so one commit carries both halves: the change and the disappearance of the note that asked for it.
