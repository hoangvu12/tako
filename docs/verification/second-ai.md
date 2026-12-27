# The second AI on Auto

A bot whose level is Auto (**Decide for me**) has each step decided by
`apps/server/permissions/decide.ts`: a read runs, an email or a purchase shows
its card, and the rest goes to a second AI, which lets the step run unseen or
shows a card with its reason. This page fakes that second AI, so no model is
called.

## Tests

```sh
pnpm exec vp test run apps/server/permissions apps/server/second-ai.e2e.test.ts apps/server/drivers/agents-step-check.test.ts apps/server/app-door/door.test.ts
```

## Faking it

The bot runs on the fake Claude, and the second AI is one more text question to
the same fake. Set these before `scripts/control-tako.ts launch` or `ui launch`,
then put the bot on Auto with `PATCH /api/bots/<id>` `{"approvalMode":"auto"}`:

| Variable | What it does |
|---|---|
| `FAKE_CLAUDE_VERSION=2.1.296` | Needed: an older CLI can't prove the question runs without tools, so every check fails |
| `FAKE_CLAUDE_TEXT_ROUTES=<file>` | The answer, read again for each question: `{"personWords": "{\"decision\":\"ask\",\"why\":\"Nobody asked for this.\",\"rule\":null}"}`. `allow` lets the step run |
| `FAKE_CLAUDE_TEXT_LOG=<file>` | Every question it got, one JSON line each; the ones about steps hold `personWords` |
| `FAKE_CLAUDE_TEXT_HANG=1` | It never answers: after ten seconds the card says it couldn't check |
| `FAKE_CLAUDE_TEXT_HOLD=<file>` | It answers only once that file exists: time to press Stop while a check runs |
| `FAKE_CLAUDE_MCP_TOOLS_FILE=<file>` | The tool calls the bot makes on its next message: `[{"server","tool","arguments"}]` |

`startFakeApps()` in `apps/server/testing/fake-apps.ts` gives a fake Google Drive
and Gmail; pass its `catalogDir` as `TAKO_APP_CATALOG_DIR`.

## What to see

- **Read:** `run_app_action` with `drive_search_files`. No card, no question.
- **Stopped:** `drive_set_public_access` with the answer `ask`. A card with "The
  second AI stopped this: …". Deny, and the same call is refused without a new
  card until the person writes again.
- **Allowed:** the same call with `allow`. No card, and it ran.
- **No answer:** `FAKE_CLAUDE_TEXT_HANG=1`. A card with "The second AI couldn't
  check this, so it asks you."
- **Stop during a check:** hold the answer, send the message, press Stop, then
  create the hold file. Nothing runs and no card stays open. The composer shows
  Stop only with `features.advancedMode` and `features.advancedStopInComposer`
  on (`PATCH /api/config`); `POST /api/bots/<id>/interrupt` does the same.
- **Email and purchase:** `gmail_send_email` shows **Send this email?** and
  `confirm_purchase` shows **Confirm purchase**, with the second AI set to
  `allow` and no question asked.
- **Password:** an `agent_browser_batch` that fills `#password`. The text is in
  neither the card nor the question log.
- **Another level:** at Ask, Accept edits, Just do it and Custom the question log
  stays empty.
