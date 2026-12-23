# Long conversations

A direct conversation is sent whole. A rebuilt or API session gets every
message after the latest checkpoint, with no message count or byte cap, and a
resumed native session keeps what it holds. Nothing is summarized ahead of time,
on a schedule or while the person is away, and the chat shows no meter, warning
or summary row.

## Exercise the real path

```sh
pnpm exec vp test run apps/server/context-compaction.e2e.test.ts apps/server/chat-commands.e2e.test.ts apps/server/past-chats.e2e.test.ts
pnpm exec vp test run apps/server/context-overflow.test.ts apps/server/context-rebuild.test.ts apps/server/compaction-summary.test.ts apps/server/compaction-archive.test.ts apps/server/message-db.test.ts
pnpm exec vp test run apps/server/side-jobs.test.ts apps/server/store.test.ts apps/server/config.test.ts packages/shared/chat-commands.test.ts
pnpm test:packaged-server
```

The fixtures launch the shared isolated server and fake engine and drive it with
`control-dusk`. `apps/server/context-compaction.e2e.test.ts` grows the fake Claude
Code's context each turn (`FAKE_CLAUDE_CONTEXT_GROWTH`) until the fake API
refuses the prompt as too long (`FAKE_CLAUDE_AUTOCOMPACT_AT`, with the person's
own `autoCompactEnabled: false` in the fixture home's `.claude/settings.json`;
otherwise the fake compacts as Claude Code does), and reads what the retried turn
was sent.

## When the model refuses the conversation as too long

Every engine's turn goes through one coordinator (`apps/server/context-overflow.ts`).
When a turn ends with an error that says the input did not fit the model's
window (`context_length_exceeded`, "prompt is too long", "maximum context
length" and the like; never an output cap or a rate limit), the coordinator
holds that error and the rest of the turn back and:

1. writes **one** checkpoint of everything but the two latest exchanges and the
   message being answered, with the bot's own one-off text call or the helper
   model, or, for an engine with neither (Codex, Pi), the engine's own isolated
   background call: no tools, no session, booked as the bot's upkeep
   (`side-jobs.ts`, booked to the usage ledger either way). The writer
   reads every part of the older history in order, each call carrying the
   draft so far; if any call fails, nothing is written;
2. if the turn had not yet streamed text, called a tool or asked anything, runs
   the same message once more on a new session from that checkpoint. Its
   events carry the first turn's id, so the chat sees one turn;
3. otherwise shows the error as "ran out of room partway through this reply",
   with the checkpoint already written for the next message.

With no checkpoint possible (no writer at all, a failed writer call, nothing
old enough to fold) the error says the
conversation is too long and offers editing the message or a reset. A second
overflow on the retry ends the same way: there is never a second retry.

Claude Code is launched with `DISABLE_AUTO_COMPACT=1`, so it does not
summarize on its own; its `PreCompact`/`SessionStart` hooks still hand back the
latest digests if it compacts anyway. ACP agents keep their own compaction;
when one reports it, its session is resent as before.

### Codex and Pi compact on their own

Neither can be stopped from compacting its own session, so each compaction is
taken once as the session's boundary and dusk writes no summary of its own for
it:

- **Codex** always compacts in the foreground before a request would overflow
  (by 90% of the window at the latest), and after a reply or in the background
  as the person's own Codex config says: dusk's launch sets no compaction option
  of its own. A `contextCompaction` item, or the older
  `thread/compacted` notice, makes the next turn send the bot's context note
  again.
- **Pi**'s switch (`set_auto_compaction`) writes Pi's global settings and also
  turns off its compact-and-retry on overflow, so dusk leaves it on.
  `compaction_start`/`compaction_end` drop the prompt receipt, so the next turn
  sends the whole standing prompt again.

When either engine compacted successfully during a turn and that turn still
ends as too long, the error carries `nativeCompacted` and the coordinator
shows the "too long" error at once: no second summary, no retry. When Pi's own
compaction failed, the overflow goes through the steps above as usual.

The driver tests cover both: `apps/server/drivers/codex.test.ts` (fake modes `compacted` and
`compacted-overflow`, and the version gate on the launch flags) and
`apps/server/drivers/pi.test.ts` (`compaction-overflow` and `compaction-failed-overflow`).

## Reset

The app's **Reset** (asked from `/clear`, `/new` or `/reset` typed alone, or
the chat menu, then confirmed) calls `POST /api/bots/:id/clear` with
`{ "threadId": "…" }`: 200 `{ ok, threadId }`, 409 `thread_busy` while a turn
runs, 404 for a thread the bot does not own. It appends a
compaction record marked `cleared` after the last message and drops the
thread's native sessions. The bot is sent nothing from before it, session
search and recall skip it, and the chat list hides it, but every message stays
stored. A typed `/clear`, `/new` or `/reset` sent straight to the messages
API is refused with 409 `confirm_reset`; on Telegram and Discord the bridge
asks first and resets on the same command sent again within two minutes.
`/compact` is ordinary text for the bot.

## What a checkpoint holds

A checkpoint (`apps/server/compaction-summary.ts`) is the writer's text under fixed
headings (Goal, Constraints and preferences, Progress, Decisions, Open items
and next steps, Critical context), then three parts no model writes:

- every message the person sent in the folded part, word for word (each cut to
  700 bytes; past 4,400 bytes the opening ask and the newest stay);
- identifiers matched by pattern (links, emails, paths, ids, amounts, dates);
- one line per fold naming
  `task-workspaces/<bot>/<thread>/context-archive/through-<id>.md`, which holds
  the folded part's tool calls with their full results (secrets masked).
  Engines with file tools only.

A later checkpoint carries the earlier one's quotes, identifiers and archive
lines forward. The replay labels it reference only and points the model at
`session_search` for exact details.

`scripts/compaction-eval/` measures recall of early facts and task
continuation across two folds of a 42-turn chat on a live model.

## ACP agents' own readings

An ACP agent reports how full its context is (`usage_update`).

```sh
pnpm exec vp test run apps/server/acp-context-reports.e2e.test.ts
```

## Tool history in a rebuilt session

A session rebuilt from the inline replay (an engine switched in mid-thread, a
rewind, a session the provider lost, a compaction) is sent what was said. With
`context.replayToolHistory: true` in config.json, or `DUSK_REPLAY_TOOL_HISTORY=1`
in the server's environment (`0` forces it off), that replay also names each
earlier tool call on one line, between the two messages it ran between, as
`[ran: Bash: pnpm test — failed]` or `[ran: Read: apps/server/config.ts — ok]`. It is
off by default, and off the replay is byte-for-byte what it was.

```sh
pnpm exec vp test run apps/server/replay-tool-history.e2e.test.ts
pnpm exec vp test run apps/server/context-rebuild.test.ts apps/server/replay-settings.test.ts apps/server/turn-context.test.ts apps/server/config.test.ts
```

The fixture's engine runs a command and reads a file each turn. The test rewinds
with `control-dusk edit` and reads the prompt the engine received: no such line
while the setting is off, both lines in order once it is on (the command, and
the file read), and the plain message for every turn that resumes its session.
It then switches the bot to the fixture's Codex and reads what that engine was
sent: the lines for each of Claude's turns. Its evidence is
`<server-log>.replay-tools.json`.

A line shows the tool, what it acted on and `ok`, `failed` or `no result
recorded`. What it acted on is the command beside the chip in the chat, or, for
a call whose chip shows none (a `Read`, a search), one argument from the input
preview behind the chip: the command, file, search pattern or query. A web
address is cut to its scheme and host (`https://hooks.example.com`), wherever it
is the whole target, so no path, query string or password in it is sent. An
input that is one plain string (a Codex web search's query) is used only when it
is a single line of at most 200 characters. Never a tool result, and nothing
else of the preview (a `Write`'s content, an `Edit`'s old and new text).

Each line is put on one line, redacted, cleared of anything that would open a
harness note (`escapeNotes` in `apps/server/peer-provenance.ts`), then clipped to 120
characters; a long path keeps its end. At most 20 lines are sent, the most
recent, only for calls between the first and last replayed message, and only
and the messages selected are the same with the setting on or off. Engines that replay natively
(API models sent the transcript itself) are unchanged. A call is
still named without a target when its preview is arguments that hold none of
those at the top level. A URL inside a command is left as the command ran.

## Bounds and limitations

Old `context.compactAt`, `autoCompact`, `idleCompactHours`, `rebuildBytes` and
`roomCompactAt` and `roomSessions` values in config.json, and a bot's `compactAt` and
`freshSession`, are read and ignored. Summed input tokens across tool rounds are
never treated as context size. A mid-reply overflow after the turn acted is not
retried, so a long tool turn on Claude Code can end with that error and the
next message picks up from the checkpoint. A Codex older than 0.156.0 gets
neither launch flag and may still compact in the background or after a reply;
each compaction is still taken as a boundary.
