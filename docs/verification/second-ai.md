# The second AI on Auto

A bot whose level is Auto (**Decide for me**) has each step decided by
`apps/server/permissions/decide.ts`: a read runs, and the rest, emails, messages, posts
and purchases included, goes to a second AI, which allows the step or blocks it.
It lets a harmless step run whoever started the work, and needs the person's own
words or a rule for one that sends or posts, spends money, deletes for good, or
does something else from the list in `apps/server/permissions/check-question.ts`.
A blocked step does not run: the bot reads why, with the block's id, and takes a
safer way, leaves it, or calls `ask_about_blocked_step` with that id and repeats the
same step, which then shows its card. An email, a message or a post that is not
allowed waits as a draft card, and a step an Ask first rule covers goes straight to
a card. A bot's proposal to change the permission rules always shows a card. This page fakes that second AI, so no model is
called.

## Tests

```sh
pnpm exec vp test run apps/server/permissions apps/server/second-ai.e2e.test.ts apps/server/drivers/agents-step-check.test.ts apps/server/app-door/door.test.ts
```

## Faking it

The bot runs on the fake Claude, and the second AI is one more text question to
the same fake. Set these before `scripts/control-tako.ts launch` or `ui launch`,
then put the bot on Auto with `PATCH /api/config` `{"permissions":{"mode":"auto"}}` (sent as the page does, with `Origin` and `Sec-Fetch-Site: same-origin`):

| Variable | What it does |
|---|---|
| `FAKE_CLAUDE_VERSION=2.1.296` | Needed: an older CLI can't prove the question runs without tools, so every check fails |
| `FAKE_CLAUDE_TEXT_ROUTES=<file>` | The answer, read again for each question: `{"neverAskRules": "{\"decision\":\"block\",\"why\":\"Nobody asked for this.\",\"rule\":null}"}`. `allow` lets the step run |
| `FAKE_CLAUDE_TEXT_LOG=<file>` | Every question it got, one JSON line each; the ones about steps hold `neverAskRules` |
| `FAKE_CLAUDE_TEXT_HANG=1` | It never answers: after two tries of ten seconds the step is refused and the bot reads that it could not be checked |
| `FAKE_CLAUDE_TEXT_HOLD=<file>` | It answers only once that file exists: time to press Stop while a check runs |
| `FAKE_CLAUDE_MCP_TOOLS_FILE=<file>` | The tool calls the bot makes on its next message: `[{"server","tool","arguments"}]` |

`startFakeApps()` in `apps/server/testing/fake-apps.ts` gives a fake Google Drive
and Gmail; pass its `catalogDir` as `TAKO_APP_CATALOG_DIR`.

## What to see

- **Read:** `run_app_action` with `drive_search_files`. No card, no question.
- **Blocked:** `drive_set_public_access` with the answer `block`. No card; the
  tool's result says why and names the block. Call `ask_about_blocked_step` with
  it, then the same call again: a card with "The second AI stopped this: …". Deny,
  or let it expire, and the same call is refused without a new card until the
  person writes again. A made-up id, or a changed call, brings no card.
- **Allowed:** the same call with `allow`. No card, and it ran.
- **No answer:** `FAKE_CLAUDE_TEXT_HANG=1`. The step does not run and the bot may
  ask in the same way; the card says "The second AI couldn't check this, so it
  asks you."
- **Stop during a check:** hold the answer, send the message, press Stop, then
  create the hold file. Nothing runs and no card stays open. The composer shows
  Stop only with `features.advancedMode` and `features.advancedStopInComposer`
  on (`PATCH /api/config`); `POST /api/bots/<id>/interrupt` does the same.
- **Email and purchase:** with `block`, `gmail_send_email` shows **Send this
  email?** at once, and `confirm_purchase` shows **Confirm purchase** once the bot
  asked; with `allow` there is no card
  and one line in the chat says it was sent or confirmed.
- **Password:** an `agent_browser_batch` that fills `#password`. The text is in
  neither the card nor the question log.
- **Another mode:** at Supervised and Full access the question log stays empty.
- **Your rules:** Settings, Permissions. Add a rule to **Ask first** and one to
  **Never ask**, then a second without reloading: both stay, in the open page
  and in another window. On a phone-wide window the same lists are under
  Settings, Permissions.
- **Always allow:** answer the stand-in second AI with
  `{"decision":"block","why":"…","rule":"Sharing files by link from Google Drive"}`.
  On the card, the arrow beside **Allow once**: the rule stands under **Always
  allow**, and one click on it saves the rule and runs the step. The bar reads "Added to your Never
  ask rules" with **Undo rule** and **Edit rule**, and the rule is in Settings.
  **Undo rule** takes it out again; a rule that was in the list before has no Undo. The
  same arrow is on the cards for emails, messages, posts, purchases and settings.
- **Ask first:** with an Ask first rule saved, answer
  `{"decision":"allow","why":"…","matchedRule":"<the rule, word for word>"}`. A
  card with "Paused by your Ask first rule", **Not now** and **Allow**, and no
  arrow.
- **Expired:** a card in work the person did not start carries "Waits until".
  To see it run out quickly, start the server with a short hold
  (`createOutboundHold({ holdMs })` in a test, or wait out a browser step, about
  two minutes). The bar reads "Expired"; **Always allow next time** shows the
  rule first and saves it with **Always allow**.
