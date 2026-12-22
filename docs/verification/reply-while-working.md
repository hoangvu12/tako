# Reply while working

## Sub-features

Matches Claude Desktop 19.46022 with Claude Code 2.1.353.

- The person's own typed message in their one-to-one chat while a turn runs
  gets one short reply, stored on that message (`quickReply`) and shown under
  its bubble. It is no row of the conversation, so the model never reads it as
  a bot turn.
- Only for a non-empty message of at most 4,000 characters, sent with plain
  Enter (no explicit Queue or Send now), with no files or images, not opening
  with a slash command (`/name` or a plugin's `/plugin:command`). Never in
  rooms, for apps, teammates, routines, relayed lines, calls, or a turn waiting
  on the person. A message the person types on one of their devices to a bot
  that lives on another (a server made their home) is their own there too.
- A message that gets no quick reply leaves one log line saying why
  (`quick reply: none in THREAD (REASON)`), never its text.
- The route is chosen once the session's `initialize` control response has
  come (or after 5 s without one, or when the session closes). Claude Code that
  lists `quick_reply_v1` there:
  the message is steered in with `quick_reply: true` and the CLI's
  `system/quick_reply` frame is the reply. Other Claude Code: a `side_question`
  control request carrying the `<aside_instructions>` prompt
  (`asideQuestion` in `apps/server/host/quick-replies.ts`) and the earlier
  replies of the chat. Engines without either: the thread's `side-reply` side
  job writes it, tool-free, from the conversation so far and the same prompt.
- A reply still pending when the turn reads the message (Claude Code's replayed
  user frame, an API bot's next request, the queue's drain, or the end of the
  turn on engines that never say), when the turn ends or the session closes, on
  Stop, or 45 s after the message was sent is dropped and shows nothing.
- A message sent while a routine or an app runs the chat's turn is never
  steered into it: it waits in the queue and gets its reply there.
- The message reaches the turn as the engine's plain steer, with no note of
  ours. A message that waited in the queue and already has its reply runs with
  Claude Code's own "you already answered" note (`answeredNote`) and never
  merges with other queued lines.
- On Claude Code 2.1.352 and later, a message that reaches the turn while a
  shell command has run for a few seconds in the foreground moves that command
  to the background (the `background_tasks` control request, at most twice per
  message), so the turn reads the message at once instead of after the command.
- Only bare stop words stop the turn (the person's own Stop); anything longer
  is a message like any other.

## Enter steers, Ctrl/⌘+Enter queues

In a one-to-one chat Enter (a tap of Send on a phone) steers by default: the
line shows in the chat at once as an ordinary user bubble and nothing waits
above the composer. Ctrl/⌘+Enter (a held Send on a phone) is the explicit
queue: only that message waits in the card above the composer, until the turn
ends, on every engine. Settings can swap the two. The send menu's Send now
stops the turn and starts over with the message.

| Engine | How a steer reaches the running turn |
|---|---|
| Claude Code | written to the CLI's stream-json stdin mid-turn; read at the next model call |
| Codex | `turn/steer` on the app-server's live turn |
| API bots (OpenAI-compatible, OpenRouter, Groq, Cerebras, Mistral, Claude API, xAI, ...) | added to the running loop's messages before its next request |
| Pi, Muse Code | the engine's own mid-turn input |
| ACP engines (OpenCode, Gemini, Kimi, Qwen, Copilot, Cursor, Cline, Grok, Droid, Antigravity, Hermes) | no mid-turn input: the line is shown at once and runs first after the turn, which is never stopped for it |

In advanced mode (`features.advancedStopInComposer`, which follows advanced mode
unless set) the composer's call button is Stop while a turn runs and the call
button again once it ends; where there is no call button (live calls off, a
room) Stop takes the mic's place the same way.

## Driving it

`FAKE_CLAUDE_QUICK_REPLY` makes the fake CLI list `quick_reply_v1` and answer
each message steered in with `quick_reply: true` with that text after
`FAKE_CLAUDE_QUICK_REPLY_MS`. `FAKE_CLAUDE_SIDE_QUESTION` answers
`side_question` instead. The long task comes from `--script`.

```sh
FAKE_CLAUDE_QUICK_REPLY="Yes, direct flights only." FAKE_CLAUDE_QUICK_REPLY_MS=500 \
  node --experimental-strip-types scripts/control-dusk.ts ui launch --script "$(cat script.json)"
```

The preview's composer reaches the fixture over plain loopback, which is not a
person's own send (only a session or the desktop app's is), so send as a paired
person: `POST /api/auth/pairing`, `POST /api/auth/pair` with the code, then
`POST /api/bots/BOT_ID/messages` with `authorization: Bearer TOKEN`.

Expected, in `GET /api/bots`: the message's row is `steered: true` and gets
`quickReply` within a second, with no new bot row; the reply shows under the
bubble. With `FAKE_CLAUDE_QUICK_REPLY_MS` longer than the turn's next step the
row never gets `quickReply`.

The permanent form is in `apps/server/steer-e2e.test.ts` (the quick reply
cases), `apps/server/quick-reply-other-device.e2e.test.ts` (a bot on another
of the person's devices, reached over the device link) and
`apps/server/host/quick-replies.test.ts`.
