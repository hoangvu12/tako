# Proactive routines

What [Proactive routines](../proactive-routines.md) promises, and how to see it
without a real Google account, a model or the Electron app.

## The end-to-end scenario

```sh
pnpm exec vp test run apps/server/proactive-routines.e2e.test.ts
```

It launches the same isolated fixture as `control-tako launch`: a temporary home
and data directory and the fake Claude CLI. `apps/server/testing/fake-apps.ts`
gives the fixture stand-ins for the Gmail and Google Calendar packages, which it
connects with an invented key, and `apps/server/testing/fake-google.ts` answers
the paths they read.

Expected:

- Connecting Gmail and Google Calendar and opening the app makes no routine,
  reads nothing, posts nothing and starts no AI turn.
- New mail and a meeting with other people become **one** run of a routine that
  checks them. Its prompt holds the mail and the invite in records blocks, and
  forged markers are defused. It runs at `--permission-mode default`, and its
  system prompt has no recent work. Only `GET`s reach Gmail and Calendar.
- The same mail again is nothing new: there is no second turn.
- An ended Gmail sign-in is a failed check, never "nothing new": the routine
  shows `checkTrouble`. Signing in again clears it at the next check.
- A routine with no checks runs at the bot's own level, as a line in the chat.
- In a read-and-draft run, the fake CLI tries to send, post to another app,
  draft to a stranger, draft twice and read. Only one reply draft to the
  thread's sender and the read reach the service. No card is shown, and the
  refusals are in the decision log. The run mounts only `agents`, `apps`
  and Tako's answerer, and Gmail's answer reaches it as records. A later
  ordinary turn's conversation search does not find the run.

## Unit tests

`apps/server/routine-checks-engine.test.ts` covers the routine engine with checks:
quiet ticks, one batched run, overlap, catch-up, wake times, backoff, the daily
cap, busy bots, and Run now. The others:

- `apps/server/host/routine-checks.test.ts`, `apps/server/host/check-plan.test.ts` and
  `apps/server/host/check-prompts.test.ts`: the checks, planner and prompts;
- `apps/server/connected-reads.test.ts` and `apps/server/records-block.test.ts`: the
  readers and the sanitiser;
- `apps/server/read-and-draft.test.ts`: the fence;
- `apps/server/routes/presence.test.ts`: presence;
- `apps/web/src/lib/automations.test.ts`: the routine display helpers.

Not verified this way: a real Google account. The paths and answer shapes
follow Google's documentation and the fixtures.
