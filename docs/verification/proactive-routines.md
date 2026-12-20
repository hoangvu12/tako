# Proactive routines and the brief

What [Proactive routines](../proactive-routines.md) promises, and how to see it
without a real Google account, a model or the Electron app.

## The end-to-end scenario

```sh
pnpm exec vp test run apps/server/proactive-routines.e2e.test.ts
```

It launches the same isolated fixture as `control-dusk launch`: a temporary home
and data directory and the fake Claude CLI. It points the fixture at
`apps/server/testing/fake-connected-apps.ts`, a loopback stand-in for the
connected-apps service that answers Composio's Gmail and Calendar tools from
`apps/server/testing/fixtures/`. The fake CLI answers the watch with a scripted JSON
result picked by a marker in its prompt (`FAKE_CLAUDE_MARKER_REPLIES`).

Expected:

- Dusk, hidden from the sidebar for the whole scenario, gets the one routine
  "Keep an eye on my day" by default within a minute of connected apps being
  there, with no card: daily at 08:00, with checks, `read-and-draft` and
  `deliver: brief`.
- The first open of the day, with nothing for the person yet, posts no brief,
  opens nothing and starts no AI turn. The first brief, posted by the watch's
  run, carries the intro line, and every later change edits it in place.
- With nothing connected, a check reads nothing and starts no turn.
- New mail and a meeting with other people become **one** run. Its prompt
  holds the mail and the invite in records blocks, and forged markers are
  defused. It runs at `--permission-mode default`, and its system prompt has no
  recent work. Only Gmail and Calendar reads reach the service, and none names
  an account.
- The 10-minute reminder and the prep card appear in Dusk's chat, and the
  brief lands there as a plain bot message (no widget): the intro, "Quick
  heads-up, one thing needs you:" with Ada's email linked to its Gmail thread,
  and today's meeting line. Its notification names that chat. The brief is
  edited in place, not posted twice.
- The same mail again is nothing new: there is no second turn.
- A reply to the brief reaches Dusk's turn with the brief quoted as
  untrusted content, and the brief is still one message.
- A Gmail error is a failed check, never "nothing new": the routine shows
  `checkTrouble` and the brief says to reconnect Gmail.
- A routine of the person's own runs as before: at the bot's own level, as a
  line in the chat.
- In a read-and-draft run, the fake CLI tries to send, post to another app,
  draft to a stranger, draft twice and read. Only one reply draft to the
  thread's sender and the read reach the service. No card is shown, and the
  refusals are in the decision log. The run mounts only `agents`, `composio`
  and dusk bot's answerer, and Gmail's answer reaches it as records. A later
  ordinary turn's conversation search does not find the run.

## Dusk as the owner

```sh
pnpm exec vp test run apps/server/host/proactive-dusk.test.ts
```

Each step starts the store, the routines and the proactive side from the files
on disk, as a restart does, with a stand-in for connected apps and no model.
Expected:

- A new install's Dusk is its Chief and gets the one watch by default. On an
  install where Dusk came after the Chief, the watch is made on Dusk.
- An existing install's watch moves from the Chief to Dusk once: same id,
  paused if it was paused, the edited instructions, the checks' state file
  unchanged, the day's run count kept. The brief's home becomes Dusk's chat,
  its intro shows again, and the Chief keeps its past card. Starting again
  changes nothing, and a routine the person puts back on the Chief stays there.
  A `watch.json` from before the handover still hands over once.
- A restart after the routine moved but before the brief and `watch.json`
  followed finishes the handover with no second watch.
- With a watch already on Dusk, the Chief's is kept and Dusk's own is
  paused; a paused watch stays paused and nothing else is left on. A queued run
  holds the handover until it ends. A frozen computer hands nothing over.
- Dusk hidden from the sidebar gets the brief message, its notification, the
  first-open answer and the add-a-key card; today's earlier brief stays in the
  Chief's chat.
- On a Team Cloud there is no watch and nothing is handed over, and a member's
  Dusk is never the proactive bot, so its briefing routine reads nothing.
- A move to My Cloud leaves an untouched Dusk behind while its watch is
  exactly as the server made it, and carries Dusk with the watch once the
  person changed it, even when nobody opened Dusk. A send that carries no
  routines is unchanged. On My Cloud the arrived watch is the only one on, and
  My Cloud's own is paused.

## Unit tests

`apps/server/routine-checks-engine.test.ts` covers the routine engine with checks:
quiet ticks, one batched run, overlap, catch-up, wake times, backoff, the daily
cap, busy bots, and Run now. The others:

- `apps/server/host/routine-checks.test.ts`, `apps/server/host/check-plan.test.ts` and
  `apps/server/host/check-prompts.test.ts`: the checks, planner and prompts;
- `apps/server/host/brief.test.ts`, `apps/server/host/proactive.test.ts` and
  `apps/server/host/proactive-dusk.test.ts`: the brief, the suggested routine (no
  routine without Turn it on, one card, Not now kept, an install that made it
  never asked, an earlier 15-minute watch left alone, owner-only answers) and
  its owner;
- `apps/web/src/components/WatchSuggestion.test.ts`: the card and its answers;
- `apps/server/connected-reads.test.ts` and `apps/server/records-block.test.ts`: the
  readers and the sanitiser;
- `apps/server/read-and-draft.test.ts`: the fence;
- `apps/server/routes/bot-messages.test.ts` and `apps/server/routes/presence.test.ts`: the
  press fences and presence;
- `apps/web/src/lib/automations.test.ts`: the routine display helpers.

## Looking at it in the real renderer

1. Start the fixture from a script that starts the fake connected-apps service
   and calls `launchVerificationServer` with `DUSK_COMPOSIO_BROKER_URL` and
   `DUSK_COMPOSIO_BROKER_TOKEN` set to it (the launcher passes a loopback
   `http://127.0.0.1:PORT` through). Drive it as the end-to-end test does:
   `POST /api/presence/active`, then `POST /api/routines/<watch>/run`.
2. Serve the renderer against it:
   `DUSK_PORT=<fixture port> pnpm exec vite --port 19872 --strictPort`.
3. Open `http://127.0.0.1:19872/` in a headless Chromium. Finish the welcome,
   then open Dusk's chat and its bot panel's routine controls. In the chat,
   the cards are `[data-widget]` elements.

Not verified this way: a real Google account. The Composio slugs and answer
shapes follow its documentation and the fixtures.
