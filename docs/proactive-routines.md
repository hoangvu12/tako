# Proactive routines

Tako makes no routine on its own: connecting Gmail or Google Calendar, opening
the app and starting the server leave the list of routines as it is. A routine
the person or a bot makes can check mail, the calendar and other routines before
it runs, and can be held to reading and drafting.

What the person said they want to hear about, their quiet hours and their
promises (`apps/server/host/proactive-prefs.ts`, `apps/server/host/commitments.ts`)
live with the bot `proactiveOwner` names (`apps/server/host/proactive-owner.ts`):
the place's Tako, shown in the sidebar or not, and the main Chief only where
there is no Tako.

## While the person is away

After 7 days in which no device opened the app and the person wrote nothing,
the main bot asks once, with a card, whether to keep the routines on. With no
answer in 3 days it pauses every routine that is on and says so, and offers to
turn them back on when the person returns (`apps/server/host/away-guard.ts`).

## Checks and access

1. **Checks before the model.** A routine can name `checks`: `calendar`
   (meetings with other people that start within four hours), `mail` (new inbox
   mail since the cursor) and `runs` (other routines' finished runs). They are
   plain code over one connected-apps session per tick, as the default account
   of each app, and only for apps the bot's own app switches let it read.
   Nothing new starts no turn and leaves no run, only "checked at". What is new
   goes to **one** batched run, each item in a records block. The cursor moves
   only once that run completes, and items are deduplicated by id. A failed or
   misshapen read is never "nothing new": it keeps the cursor, backs off and
   shows its trouble.
2. **Read-and-draft runs** (`access: "read-and-draft"`), in
   `apps/server/read-and-draft.ts`. Everything is allow-only:
   - the run runs as Supervised, and the server refuses every request in it outright,
     never as a card;
   - its Tako routes are conversation reads, its own results, the
     engine's hooks and the connected-apps relay;
   - through the relay it reads Gmail and Google Calendar, and may write one
     draft per thread, replying to that thread's sender, in a thread its checks
     handed it;
   - Gmail's and Calendar's answers reach it as records;
   - no web search, browser, computer, phone or other tools; no memory, recent
     work, team notes or skills in its prompt beyond the person's standing
     rules (up to three always/never lines, under the run's words); nothing
     captured into memory;
   - its conversation stays out of recall, recent work, `list_threads` and Chief
     notices.

   The model work needs an engine whose every tool use reaches Tako's
   answerer (Claude today). On any other engine its checks hand it no mail
   and no meeting.

## Script-only routines

A script check (`probe.kind: "script"`) with `post: true` runs its command on
schedule and posts what it prints as the bot's reply. No AI turn runs.

- **Posts.** Any output, as written.
- **Quiet.** Empty output, or a last line of `{"wakeAgent": false}`.
- **Fails.** A non-zero exit or a timeout. The routine's `timeoutMinutes` sets
  the limit; without it the limit is 60 seconds.
- **Fence.** The script runs read-only by default.
- **`access: "full"`.** Runs it outside the fence, as the server's user, so it can
  write files. A bot cannot grant this alone: the person approves it on a card.
  The card also says the script posts without the AI.
- **`saveTo` (tool: `check.save_to`).** Tako writes each new output to a file in
  the bot's own folder (`workspaces/<bot>/<path>`), so a script's results can be
  used locally with no full access card. The path must stay inside the folder,
  is never followed through a link, and never lands on `MEMORY.md`, `memory/`,
  `SOUL.md` or `skills/`. It replaces the file each time, or with
  `saveMode: "append"` (`check.save_mode`) adds a `## <time>` line and the output,
  keeping the newest 1 MB. A test run saves nothing (`apps/server/routine-save.ts`).
- **On Tako cloud.** Script checks run there too, in the bot's box exactly as
  background jobs do (docs/background-jobs.md "Where it runs": its mounts,
  egress gate, seccomp filter and environment allow-list, `HOME` in
  `workspaces/<bot>/.jobs/home`). Only the owner's own chat may set one up, as on
  a desktop. `access: "full"` is refused on a Cloud, and a box that is off fails
  the check with one plain sentence instead of running the script bare.

## Reliability, for every routine with checks

- **Overlap.** While a run works, checks still run, but hand the AI nothing until it
  ends.
- **Catch-up.** However late the computer wakes, missed checks merge into one,
  never a missed run.
- **Backoff.** After a failed run the next waits 15 minutes, doubled each time,
  at most 4 hours, with jitter. The owner hears once per failure streak.
- **Busy.** A run of checked items waits for a busy bot without a notice and
  never fails for being busy.
- **Throttle.** At most 24 AI runs in any 24 hours; then items wait.
- **Boot.** The first checks wait two minutes after start.
- **Wake.** Only the checks' next on-time job (a meeting to prepare) keeps the
  desktop awake or wakes a sleeping Cloud. Plain mail checks run whenever the
  machine is awake anyway.
- Every other routine keeps main's rules: one quick automatic retry, usage
  limits waited out, one notice per owner cause.

## State and privacy

- `routine-checks.json`: per routine, cursors, judged ids, meetings prepared and
  the items a run holds. Ids and times only.
- A card or message an older version built from records carries `serverCard`. A
  bot can't edit it, and it replays into a turn only as records.
- Presence is recorded for the owner only.
- Routines carry `checks` and `access` through moves and team backups. The move
  freeze pauses them like any routine.

## Intentions become automations when they are said

"Remind me...", "check back on this tomorrow" and "tell me when X happens" are set up in the same turn, never kept as
words the bot hopes to remember (prospective recall fades with context length; facts do not). The trigger part of the
system prompt (`TRIGGER_PROMPT`, `apps/server/system-prompt.ts`) maps them: a reminder is a once schedule or `wait_until`
kind=time, a check back is `wait_until` kind=time with `follow_up`, a "tell me when" is `wait_until` when a plain check
can see it, else a trigger whose instructions pause it once it has told the person. Caps, from OpenClaw's anti-nag
defaults: at most 3 nags about one thing, at most one a day, and a watch for something that may never happen ends
within 90 days (a wait ends on its own after its hours).

The server never reads a reply to decide that a promised follow-up is missing: setting it up in the same turn is
the bot's job, as the prompt says.

## Not in v1

- More than one account per app.
- A sweep of old run conversations.
- A run against a real Google account: the action names and answer shapes
  follow its documentation and the fixtures in `apps/server/testing/fixtures/`.
