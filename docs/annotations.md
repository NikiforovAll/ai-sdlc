# Annotations

A reader who disagrees with the document says so on the page. On a served page press `a` — or click ANNOTATE in the masthead, beside the repo mark — then click the thing that is wrong and write a sentence. While the mode is on the viewport is ringed in green, so a click never means something the reader did not expect. The note is anchored to the model id underneath the click — an activity, a tool, a role — so it survives a re-render and an edit that moves the node. A note about a whole process, or the whole team, goes on the title in the masthead. A click on empty space does nothing, so every note sits beside the thing it is about.

The composer names the whole chain the click sat inside — `feature → write-spec → spec-interview` — with the nearest step chosen. A tool is drawn under every activity that uses it, so a note about it is usually a note about one of them: click a step to move the anchor up, and the rest is the note's `context`, which `ai-sdlc annotations` prints under the note.

Arming the mode marks every node that already carries a note. Click one and its thread opens beside the node: every note on it in the order it was written, each line saying who wrote it and when, with an empty box under the last line. `REPLY` (`ANSWER` on a question from an agent) adds your line to the thread; `edit` on a line of your own puts it in the box to rewrite in place; `+ NEW NOTE` starts a separate note on the same node; `delete` on any line removes it from the YAML after a second press. A note and its replies count as one, and resolving or deleting the note deletes its replies.

The ANNOTATE switch shows how many notes the folder holds, whether or not the mode is on. With the mode on, the bar in the bottom-left corner says where they are, `2 notes here · 1 in feature`, and NEXT opens them one at a time. After the last note on a page the button becomes GO TO, and it opens the next document that has notes with the mode still on.

Each note lands in the YAML, in an `annotations:` list on the node it is about, so one file holds a node and everything said about it. A note about one activity's use of a shared entry sits on the activity and names the entry in `about:`. No figure draws the list, and the export leaves it out unless you pass `--with-annotations`. `ai-sdlc annotations <team-dir>` prints what is waiting and `--resolve <id>` deletes one that has been folded into the document — the YAML is the record, so a note whose change is already made is noise.

Draining that inbox is the `skills/sdlc-annotate/` skill's job: it reads the notes, shows one plan for all of them and asks its questions in a single round before it edits, folds each one into the YAML — reading `context` to tell a note about a tool from a note about one activity's use of it — and resolves only the ones it landed, leaving open whatever needs a decision the note does not contain.

```sh
# in Claude Code, after a reading session
/ai-sdlc:sdlc-annotate ~/teams/acme
```

The same skill can stay on the line. Ask it to run live and it waits on `ai-sdlc annotations <team-dir> --wait`; the bar then says `AGENT LISTENING`. Write your notes, press `SEND 3 →`, and the agent takes the notes you wrote, edited or replied to since the last send as one batch, edits the YAML and waits again. The button shows only while there is something new to send. The page reloads on each edit. A node whose thread ends on the agent's word shows `↩` beside its note count. A note the agent cannot settle comes back as a question on the node, and `↩ ANSWER` then SEND continues the exchange. SEND with no agent on the line keeps the batch for the next one that waits.

Annotations are written on `serve` only. The exported file has no server to write to, so by default it carries no annotation layer. `ai-sdlc export <team-dir> --with-annotations` keeps the notes in the file: the ANNOTATE switch, the counts and NEXT work as on a served page, and the file has no way to write, edit, reply, delete or SEND. `ai-sdlc example` shows notes but does not save them. `check` validates the shape of a note, that its id is used once, and that it sits on a node that takes notes. `status` counts the open notes and lists any whose `about:` names nothing.
