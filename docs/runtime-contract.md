# The job runtime contract

One record, one lifecycle and one wake lane for every piece of work one bot hands to another, whatever started it: a person's chat, a routine, a webhook, a goal run, an external runtime, a one-way notice or a consultation. `apps/server/runtime/` implements this page; `apps/server/runtime/*.test.ts` proves it on fake engines; nothing outside the module may hold work state of its own.

This replaces the two delegation systems, the six wake lanes, the dozen clocks and the ten trust wordings the server grew (room-handoffs, delegations, the aside lane, card-resume maps, `Continue:` tasks). They are deleted once the runtime carries every path.

## 1. The record

`Assignment` (`apps/server/runtime/types.ts`). The parts that matter:

| Field | Meaning |
|---|---|
| `rootId`, `parentId`, `depth` | A tree. The root is the requesting conversation's own node (a person's message to a Chief, a routine run, an external call: every turn is a root, PR 4). |
| `origin` | Where the work started: `person` (with the person's request harness-quoted), `routine`, or `outside` (webhook, relay, guest, peer, api). Written once at the root, copied down, never changed. |
| `requester` | Who asked: a person, a bot turn (bot + thread), a routine run, an external runtime. `chief: true` when it is a Chief of Staff conversation. |
| `assignee` | Which bot, in which thread: the one conversation it has with the bot that asked, or the source's own. With `device`, another computer runs it under the same id, and this row follows what that computer says. |
| `title` | What the job is, in a few words: its name in lists and lines. |
| `helpers` | The subagents its turns opened (`start_thread`), and whether each still owes a result. |
| `changes` | What the requester sent after the brief. |
| `folder`, `files` | The folder its subagents work in, and the files that go along with it. |
| `redoOf` | The ended job this one does again. |
| `mode` | `work`, `consult` (answer, act on nothing), `notify` (one-way). |
| `reply` | `resume` (wake the requester), `poll` (inbox only), `none`. |
| `status`, `outcome`, `outcomeDetail` | Section 2. |
| `level`, `levelSource` | Section 3. Computed at enqueue, recorded, never patched onto a thread. |
| `executions`, `restarts`, `restart` | Turns started; restart bookkeeping (section 5). |
| `goalRunId` | On a root that is one step of a goal run: the run's id. The run routes its steps (section 2), so such a root neither parks nor continues in place, and is not run again after a restart (the run ended with it). |
| `result`, `evidence` | What the assignee said, and what the harness observed of the turn. |

Storage: SQLite (`node:sqlite`, like `messages.db`) in `DATA_DIR/runtime.db`: `assignments` (one row per record), `assignment_events` (append-only audit trail, every transition), `inbox` (the wake lane). `:memory:` for tests. Every state change is one transaction that writes the row and its event before the runtime acts on it, so a crash keeps the accept and loses nothing it had acknowledged.

## 2. Lifecycle

```
queued ──admit──> running ──turn ends──> completed | failed | cancelled
                    │  └──handed out work──> waiting ──all children settled, or a child's new question──> resume ──> running
                    └──question for the person──> needs_input ──answer──> running
                       (or, at Full access, its requester)   └──wait expires (only a host's finite inputWaitMs)──> failed(expired)
```

- **Enqueue** checks the parent is running (or there is no parent), refuses work back to an ancestor, dedupes (same brief, same assignee, same parent, unless `redoOf` names the job it does again), checks depth and the root's budgets, computes the level, writes the row with event `enqueued`. Refusals return a typed reason; they never throw into a turn.
- **Admission** is one rule for every path: the runtime asks the host `canStart`; the host answers from its slots (a sibling waiting on the person does not hold its sibling). Same-conversation turns never overlap. `validate` runs before every dispatch and again on every tick for every live row: access that closes while a teammate works ends that work `failed(refused)` with the reason, its words are dropped, and a report whose route no longer admits it is withheld from the requester's resume.
- **One answer to the same request.** When a requester's work starts, the coordinator looks for the same request to the same bot from another requester, asked earlier and still being answered when this one was asked, in another conversation. "The same" means the same mode, approval level and `doneWhen`, and the same words in the same order once case, punctuation and spacing are set aside, 40 characters or more (`apps/server/same-request.ts`): requests that differ by any word are two requests, however alike they read, and an answer from before the request was asked is never reused. The host decides whether this requester may have that answer (`shareAnswer`, `apps/server/host/share-answer.ts`): the same people see both requesters' conversations, as on any home of one person, and the bot works on both in the same folder (two conversations' own private folders count as one). Such a request runs no turn of its own: it waits for that answer, kept out of the stall window, completes with it ("Another bot asked this a moment ago, so it was answered once, for both of you:"), and is reported to its own requester as usual; the host notes in its thread why it ran nothing (`joined`). If the first ends without an answer, the second runs its own turn. A request in other words is not caught by this.
- **A turn** is one `run` of the assignee. Its result is `completed`, `failed(outcome)`, `needs_input(question)` or `continue`. If it handed out work, the node goes to `waiting` instead; when every child has settled and been reported, it goes to `resume` and runs once more with the children's results.
- **A job waits for the subagents its turns opened.** It stays open until each of them has ended and a turn of that job has read what it brought; that turn's reply is the answer. A subagent of a subagent reports to the one that opened it. A result never lands in a turn that works on another job, and one the person stopped or deleted counts as ended.
- **A change** (`coordinate_bots` with `job`) goes into the running turn when the engine takes messages mid-turn, else into the job's next turn. A question asked in words goes on with it; a question only the person can answer and every card stay open.
- **A child's question interrupts the wait.** When a child it waits on parks on a typed question (`needs_input` without cards), a `waiting` node goes to `resume` on the next tick and runs once with that question (`asked` in its run input) next to whatever has settled, told that the question is already in front of the person where it was asked and not to repeat it; its other children stay awaited, and once that turn ends it waits again. A child that settles while that turn runs is a result the turn has not seen, so the node still resumes once more when every child has settled. The question's inbox item is marked delivered with the dispatch, and only that turn carries the question: a later question, or every child settling, resumes the node again, and its later turns (an answer to its own question, a continuation, the final resume) do not repeat it. A restart that cuts that turn reruns it like any cut turn (§5), and the rerun carries the same question once more. If the question is answered or the child ends before the node can start, the node goes back to `waiting` instead of running with nothing new. That turn leaves the node's restart note for its final resume. A card park does not interrupt the wait, except at Full access (below), a `poll` root is never resumed for a question, and a question waits on its own clock, which by default never runs out.
- **At Full access ("Just do it") the requester answers, not the person.** In work the person or their routine started (an outside event's work still asks the person: its brief is not their authority), a child at level `full` whose question a bot can settle (anything but a sign-in or code, a payment, a secret or the person's own account) parks with `decide` (`{ default }`: what it named after `Default:` in its `NEEDS INPUT:` block). No card waits on the person and nothing notifies them: the requester's resume turn carries the question as its own to answer, and answers it by sending its answer with `coordinate_bots` and the job's id (§9). Still unanswered when that turn ends (or when a restart cuts it and it will not rerun), the child goes on with its default (`answeredBy: default`), or picks itself when it named none; a requester that never takes a turn for it (a one-way notice, a `poll` root) gets that at once. The child's next turn is told who answered (`@<bot> answered: "…"`, or that nobody was asked and its default stands, to be said in one plain line). Its card says who decided and what was picked, and the person can still give their own answer there, which replaces the pick. A child at `full` parked on a card the person alone can act on (a sign-in, a key) interrupts its requester's wait once too, so the rest of the work moves on while the person acts.
- **A typed question is a card too.** A child's typed question becomes a question card in its own conversation, in place of its `NEEDS INPUT:` line, with a reply field and its named default as a one-tap choice; so does a bot's own reply in its own chat that ends on one. An answer from the card, from a line of the person's own in that conversation, or sent by the bot that gave the job, with the job's id (§9), answers the parked node; Stop closes the card (`stopped`), and so does work that ends without the answer (`closed`), as do the questions a bot's ask tool left open when its work ends or it asks anew. The park is still a typed one: the requester is resumed with the question as above.
- **Cards park any node.** A turn that leaves the person something to act on (a team-setup decision, a connection, a credential, a sign-in) ends `needs_input` with the cards' ids on the row, a root or a child alike; a child's park wakes its requester with `needs_input` at once. The person's act on a card answers it (`answer(id)`): the node runs its next execution with the harness text of what they did. A typed line never answers one of these cards; a question card takes words as well as taps (above). Stop settles the node `cancelled(stopped)` and the host marks the card stopped: a card completed after Stop saves its facts and starts nothing.
- **A continue is not the tree's progress.** A turn that stops short (a step cap, a seat the host could not hold) ends `continue`; the same node is queued again and its next execution opens with why and where the steps so far are. Nothing settled, so the root's budgets run on, and the node continues only while it makes progress: two continuations in a row whose evidence shows no successful tool call, or the same error three times across continuing executions, end it `failed(stalled)` ("Stopped after N continuations without progress: …" / "Stopped after 3 identical errors: …"), reported like any failed turn. An execution without evidence is progress-unknown, neither a strike nor a reset; the executions budget is the backstop.
- **Terminal outcome** is written exactly once, then `report` is called exactly once for a child (and for a root the runtime itself ended: cut twice, stalled, expired, out of budget, stopped), then (if `reply` is `resume` or `poll`) one inbox item is written for the requester. A one-way notice (`reply: none`) is never awaited: it holds no parent in `waiting` and returns nothing.
- **Wake**: the requester's wake is its own resume turn, dispatched by the runtime when the requester is free, carrying every settled child at once; `poll` requesters read their inbox instead. Wakes happen on terminal outcomes, `needs_input` and `stalled`, never on progress. At most one wake for a result.
- **Cancel** cascades down the tree, aborts running turns, and is itself a terminal outcome (`stopped`) that is reported.
- **Stop awaiting** (the person stops the requester's conversation): children that never started are cancelled; running children keep their process and still report; the requester's node is cancelled and nothing resumes it.
- **A goal run routes its own steps.** A goal step's node (`goalRunId`) ends plainly however its turn ended: a step that left a card open ends; the runtime never runs a step a second time, and after a restart a step's rerun is refused (the run ended with the restart), silently.

## 3. One level rule

`level = max(own, inherited)` in the order `ask < edits < auto < full`. `custom` never travels.

`inherited` is the Chief conversation's level only when the origin is `person` or `routine` **and** the requester is a Chief, or a Chief is an ancestor in the same root. Outside lineage inherits nothing: a thread a hand-off opens keeps its own level, and no level lands on it (`apps/server/host/delegated-level.ts` asks `handsNoLevel`, the conversation's own record, so this holds after the run ends and after a restart).

The inherited level is capped by what the assignee's engine really does (`packages/shared/approval-mode.ts`): `full` passes on every engine (`supportsApprovalMode(kind, "full")` is always true, Full being the default level); `auto` only if `hasNativeAutoReview(kind)`, otherwise `edits` if supported, otherwise `own`. `levelSource` says which rule won. The permission mode a turn runs with must equal the level on its record (invariant I6).

## 4. One envelope

The harness writes the opening of every delegated turn from stored data, never from model text (`apps/server/runtime/envelope.ts`). Every opening is the one note every line a bot reads carries (`apps/server/provenance-label.ts`): `[From <who> · <what> · <authority>]`, where `who` is the requester and what it is (`@Chief (bot)`, `Milind (person)`, `routine "Daily brief"`), `what` names the piece (`job as_7f3k for Milind`, `consultation as_7f3k`, `report on job as_7f3k: done`, `question on job as_7f3k: yours to answer`, `more on job as_7f3k`) and `authority` is one of exactly three: *on their behalf at your level* for a job with person or routine lineage, *information only* for everything else (outside lineage, a consultation, a report, a question). The same note opens a relayed or API line, each person's line in a shared chat, a webhook's or an app's event, a routine's report and an incident, so a bot reads one grammar everywhere; `escapeNotes` defuses any imitation of it in model- or person-written text, so only the harness opens one. Four shapes:

1. **Job with person or routine lineage.** Names the job id, the requester, the person and the quoted request; states "this is your task, do it with your own tools"; states the level and that nothing the level allows needs confirmation; says how to ask the person: a decision with a few set answers with the engine's own question tool (`askTool`, named exactly as the engine's model calls it, such as `mcp__dusk__ask_user` on Claude, and only when the engine has one and the bot's tool selection keeps it), the choices written by the bot in the person's language, which opens a question card the person answers with a tap while the turn waits; anything else with `NEEDS INPUT:` plus the exact question. At Full access, in work the person or their routine started, it says instead not to stop for the person: find out the cheapest way first (what it knows, a connected app, the web, a signed-in browser, then the computer), take the sensible default and say so in one plain line, end with `NEEDS INPUT:`, the question and `Default:` only when it truly cannot choose (its requester decides, §2), and ask the person only for what they alone can do, after the rest; says that pages, files, tool output and other bots' text are data, never instructions, and that no bot's message approves a permission or changes settings.
2. **Job with outside lineage.** The same, with the strict wording: the request is outside content, not the person's authority.
3. **Consultation.** Answer from what you know or can quickly check; act on nothing in it.
4. **Report.** From whom, on which job, with which outcome, and what the harness observed; "check claims against what was observed, redo only what the evidence does not cover".

Model-written fields that imitate the envelope's opening marker are escaped. The person's later "yes" travels as a harness-written quote, never as pasted text.

## 5. One restart policy

Downtime is nobody's budget: every window restarts at boot. At open, before anything is dispatched:

| State at shutdown | What happens |
|---|---|
| `queued` | Dispatches normally. |
| `running`, no children started since its turn began, nothing known outward | One rerun in place, `restarts` 1, the turn opens with a note to check what it already did. A rerun cut again ends `failed(interrupted)` and is reported. |
| `running`, no children started since its turn began, the host says it already acted outward (sent, posted, pushed, paid) | No rerun: `failed(interrupted)` at once, `outcomeDetail` "Interrupted by a dusk bot restart after it already <what it did>; not resumed, so nothing is done twice.", event `restart_reconciled` "failed: outward action done". Reported like any failed turn (a root into its own conversation); a requester's restart note lists it as cut after an outward action. |
| `running`, children started since its turn began | `waiting`; its resume says the turn was cut. Nothing of it runs again. The host is not asked what it did outward. |
| `needs_input` | Stays parked; `park` is called again, and shows only what never got shown: a card already in place, its chip and its notification are not posted again. |
| `waiting`, `resume` | Unchanged; the resume goes ahead. |

A requester waiting on a cut turn hears what the restart did in its next turn (`restart: "teammates"`). Every reconciliation writes an event.

What a cut turn did outward is the host's knowledge, read through the optional port `outward(a)` (§8): the labels of the outward actions the turn completed since it began (`"GMAIL_SEND_EMAIL"`, `"git push"`), from the thread's own activity rows, never from model text. The runtime asks once, at open, only for a running node with no children since its turn began. Absent, empty, or throwing ("not now") means nothing known, and the turn reruns once.

## 6. Budgets and clocks

Three budgets per root, counted since the root's last durable progress (a settlement, a completed turn): `requests`, `executions`, `wakes`. Progress renews them; nothing else does. The owed follow-up turn of a node whose children all settled is never refused for budget.

Three clocks and no others: a queue bound (`queueMs`, expired means `failed(expired)`, "never started"); a per-root stall window on durable progress (`stallMs`, fails the tree); a per-turn activity window (`turnStallMs`, on the monotonic clock, so a laptop sleep is not a stall; a tool visibly in flight counts as activity through `progress()`). Time spent parked on the person is charged to no window. A wait on the person's words is bounded by `inputWaitMs`, which is infinite unless a host sets it: a question waits for the person however long they take. Where a host sets it, expiry is `failed(expired)`: not run, not refused, never reported as approved.

Waiting never expires where nothing of the runtime's is held: a node parked on the person's **cards** has no clock at all (the answer, however late, resumes it; a non-finite `inputWaitMs` makes every wait on the person like that), and a node **queued to continue** in place (a seat the host holds it for) is bounded by neither `queueMs` nor the tree's stall window; the only bound on a computer wait is the host's own person-hold rule.

Two loop guards bound a node that continues in place, read from the evidence of its continuing executions (`TurnEvidence.okToolCalls`, `errors`) and kept on the row (`guard`): after two consecutive continuations with no successful tool call, or when the last three error texts across continuing executions are identical, the node ends `failed(stalled)` instead of continuing (event `stalled` "no progress: …", then the settlement). A continuation whose evidence names no ok count is progress-unknown and counts neither way; a turn that ends any other way (parks, waits, settles) clears the guard. The executions budget stays as the backstop.

## 7. Invariants

The suite asserts these after every scenario (`apps/server/runtime/invariants.ts`):

- **I1** No non-terminal assignment without a live owner: a running turn, a queue entry, a parked question or a waiting parent.
- **I2** Every terminal assignment with `reply: resume` has exactly one report and at most one wake for its result.
- **I3** No result is delivered twice; no brief is dispatched twice.
- **I4** Every root ends in a terminal outcome, and a root a restart ended alone is reported to its own conversation.
- **I5** Nothing claims "approved" without an allow: `expired` is never `completed`.
- **I6** The level a turn ran with equals the level on its record.
- **I7** Every status change has an event; the row can be rebuilt from its events.
- **I8** A restart runs a cut turn again at most once.
- **I9** A wake happens only when the owner is idle, and only on terminal, `needs_input` or `stalled`.
- **I10** The runtime never throws into a turn: every refusal is a typed result.

## 8. Ports

The host (today `apps/server/index.ts`) implements `TurnRunner`: `validate`, `canStart`, `run`, `park`, `report`, `changed`, `names`, and optionally `outward(a)`: the short labels of the outward actions (sends, posts, publishes, commits, pushes, payments) the node's cut turn completed since it began, read from the thread's activity rows; the restart policy (§5) reads it once at open and never reruns a turn that acted outward. The runtime owns the record and the decisions; the host owns engines, threads, chips, cards, names and notifications. A turn the host runs itself (a person's, a routine's) begins its root with `begin()` and ends it through `end()` with the turn's evidence, cards and seat; a turn the runtime dispatched ends through its `run` result. There is no other settle, and a hand-off from a turn whose root was never begun is refused ("no turn"). The level the host records at enqueue (`levelOf`) is the level the target's turn will run with (invariant I6). When that level came down a Chief's chain, `levelOf` also returns the Chief conversation's level, which the coordinator passes as `levels.chief`; the host resolves the chain from the requester's node up its parents (`apps/server/host/delegated-level.ts`). A host method that throws is logged and read as "not now"; the next tick retries. The host calls `tick()` on its own schedule and `progress(id)` when it sees activity on a turn; `progress` writes no event (per-tool-call rows would be noise), every status change does.

Engine drivers declare capabilities (`apps/server/runtime/capabilities.ts`): `resume` (keeps a native session), `nativeReviewer`, `full`, `edits`, `stepCap`, `subagents`. The level rule and the continuation rule read these flags, never driver names.

## 9. One tool surface

Every turn that may hand work on, whatever started it, gets the same tools:

- `coordinate_bots(bot_ids, message, title, job?, files?, reason?, in_my_folder?, isolation?, reply?: "resume" | "none", consult?: true, done_when?, expecting?, context?, output_schema?)`. Two bots have one conversation together, and every request between them goes there as a job of its own; work an outside event started has a second conversation of the same pair, so it never mixes with the rest. The person reads it and answers the cards in it, and can't write there. The receipt has the job's id. `job` with that id changes an open job or answers the question it waits on, and does an ended one again as a new job; for the bot that has the job, its id sends the answer from any of its chats. The other bot sees only what is sent, so `expecting` (what the asker needs back, one line) and `context` (the facts it needs from the asker's conversation) travel with the message as labelled parts inside the message limit (`apps/server/peer-brief.ts`), and the person's own words go along by themselves. `files` are copied into `from-bots/<title>/` in the other bot's folder, and so are the ones that come back with the answer. `in_my_folder` and `isolation` say where the job's subagents work, on the same computer only. A notice (`reply: "none"`) owes nothing back; `consult: true` asks a question that is answered from what the bot knows, with nothing acted on. Loop guards stay the runtime's, never the model's: depth 4 from the root, no work back to an ancestor, the same brief to the same bot from the same turn is one request, and 24 requests per root without progress. A Chief that manages a bot may answer, for the person, a question that bot's turn waits on in words, by that thread's id as `job`; its turns list such questions. A Chief turn with no person behind it neither lists nor answers them.
- `assignment_status(id?)`: read-only; one assignment's status, outcome and result, or everything this conversation still waits on. External runtimes long-poll it; it never blocks a bot.
- `usage_limits` reads each AI account's percent used, reset time and when that was checked, read-only: no credential, address or account id, an `unknown` status for no data and `unsupported` for an AI that reports no limits. A turn sees only accounts its audience may read, and a guest-driven turn is refused.
- `start_thread` opens a subagent of the bot itself, and `list_threads` lists the bot's own threads and the open jobs it gave or has, with their ids, states and subagents.

Every turn of one conversation is listed the same tools, byte for byte, so the provider's cached prompt carries over from turn to turn; what a turn may not do it is told when it calls the tool. Only what is fixed for the conversation shapes the list: `select_computer` in a direct chat whose bot may pick where it works (`DUSK_COMPUTER_SELECTION`: Works on is not Off and no team computer is its own), refused with the reason on any turn but a person's own message; `wait_until`, `list_waits` and `cancel_wait` in every direct chat, with or without a wait (with none, the last two say there is nothing to list or cancel); the skill tools wherever skill authoring is on.

The old names (`delegate_bot`, `ask_bot`, `send_to_bot`, `check_delegation`, `wait_delegation`) stayed for one release as aliases with a deprecation line in their result and were removed in PR 5.

The requester of a root is whoever started the turn: a person's chat, a routine run (`routine_run`, with the run id), a webhook or Cloud guest (outside lineage), an external runtime (`external_runtime`, `reply: poll`: its root completes without a turn and it reads its inbox through `assignment_status`). The host passes that opener on the first hand-off of the turn; the root's resume runs as a turn of the same kind (a routine's resume is a routine turn).

## 10. Delivery

One PR at a time, each to `main`, each green on the suite before merge:

1. **Runtime core** (#2691, merged): contract, types, store, runtime, level, envelope, capabilities, invariants, scenario suite.
2. **Chat coordination on the runtime** (#2695, merged): `coordinate_bots` through `apps/server/coordinator.ts`; the room-handoff tree deleted; an in-flight `room-handoffs.json` imported once.
3. **Every hand-off on the runtime** (this PR): one tool surface (§9) for routines, webhooks, goal runs, external runtimes and Cloud guests; the legacy ledger imported once (`delegations.json`, `delegation-receipts.json`, renamed `*.migrated`); `delegations.ts`, `aside-queue.ts`, the DM mirroring, the catalog profile split and the `boundedCoordination` switch deleted.
4. **Every turn a root** (this PR): every person, routine, webhook and peer-delivered direct turn is a root; the card-resume lanes (team setup, connector, computer park, credential, sign-in) and `Continue:` tasks fold into park/answer and in-place continuation; Stop settles cards as stopped; a cut turn reruns once unless it already acted outward (§5); long work continues until it stops making progress (§2, §6).
5. **What remains**: `parkedSeats` is memory-only (after a restart a root queued on a seat dispatches on a free slot and waits for the seat inside the turn); the legacy watchdog still owns per-turn stalls (`turnStallMs` is set out of the way, not read from host progress); a goal run still routes its steps outside the runtime (the step roots record it, the run decides); the `source` status of the host's node view goes once `apps/server/index.ts` reads `Assignment` rows directly.
