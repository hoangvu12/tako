# Real browser and model checks

Both are opt-in. The fixtures never use the operator's browser profiles, provider
logins or API keys, except the one sign-in file named below.

## Native local browser without a VPS

```sh
DUSK_VERIFY_BROWSER_BINARY=/absolute/path/to/agent-browser \
DUSK_VERIFY_BROWSER_CHROME=/absolute/path/to/chrome-headless-shell \
pnpm exec vp test run scripts/testing/local-browser.e2e.test.ts
```

On macOS, this opt-in check uses the real native engine and headless Chrome
against a loopback form, through the normal browser proxy and a scripted fake
model turn. It navigates, fills a name, clicks Say hello and reads the resulting
greeting. The temporary workspace has no VPS alias or computer MCP server;
peer, browser and data tools still mount. A fixture-only subprocess guard
records and refuses Docker or Podman launches, and the browser workflow must
record zero attempts. Bounded action/readback evidence and the server log stay
at the printed paths; all browser profiles and server data are disposable.

This proves native browser actions, not control of arbitrary Mac applications.
Actual desktop interaction still requires the app's macOS Accessibility and
Screen Recording permissions and remains outside these tests.

## Real Codex chat-to-action acceptance (opt-in)

This uses real model quota. Supply the installed CLI, sign-in file and model
explicitly; the recipe copies only that sign-in into a disposable home. It
does not import personal chats, provider settings, skills or browser profiles.
Never point its requests at the user's running app.

```sh
DUSK_VERIFY_CODEX_CLI=/absolute/path/to/codex \
DUSK_VERIFY_CODEX_AUTH=/absolute/path/to/auth.json \
DUSK_VERIFY_CODEX_MODEL=your-supported-model \
node --experimental-strip-types scripts/verify-codex-surface-live.ts
```

Open the printed preview, select Ziggy, and send ordinary requests without tool
names: open the printed test page, fill the name, click Say hello and verify
the greeting. Confirm the actual screenshot, not just the model's answer.
Use the composer to select **Decide for me**, then ask it to change the name
and open/read the dialog. Routine tool actions should not produce repeated
approval cards; provider review may still ask about other actions.

Ask for Chrome on an unconfigured cloud computer. It must inspect real choices
and report the blocker, not act on a host and claim that it is a VM.

Ctrl-C closes the exact fixture and removes the copied sign-in and browser
data. VM/cloud transport and turn-bound switching are separately covered by
`apps/server/chat-vps.e2e.test.ts`, `apps/server/vps-routing.test.ts` and
`apps/server/index.test.ts` with
isolated providers. These are not evidence of real cloud provisioning.
