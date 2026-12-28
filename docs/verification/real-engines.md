# Real engines with a fake model

The fake engines in `apps/server/testing/` say what we believe an engine does. To
see what Codex, Pi or OpenCode really does with an approval card, run the real
program against a model server of your own on 127.0.0.1. It costs nothing and
needs no account.

Do this only on a disposable machine where no engine is signed in. Tests refuse
real engines unless `TAKO_ALLOW_REAL_ENGINES=1` is set, and that variable turns
the protection off for every engine on the machine.

## Install

Give each program its own folder, so two versions can sit side by side:

| Engine | Package | Program |
| --- | --- | --- |
| OpenCode 1 | `opencode-ai@1` | `opencode` |
| OpenCode 2 | `@opencode/cli` | `opencode2` |
| Codex | `@openai/codex` | `codex` |
| Pi | `@earendil-works/pi-coding-agent` | `pi` |

## The model server

One HTTP server on 127.0.0.1 that streams a tool call for the first request of a
turn and plain text once the last message is a tool result. OpenCode and Pi use
`POST /v1/chat/completions`; Codex uses `POST /v1/responses`.

- On Auto the second AI asks the same server. Its request has `neverAskRules` in
  it; answer with the text `{"decision":"allow","why":"...","rule":null}`, or
  `"block"` to have the step refused.
- Give Codex a model name it knows, such as `gpt-5.6-sol`. With any other name
  it leaves out its patch tool, and file changes can't be tested.
- An OpenCode 2 helper is a second conversation on the same server. Put a word in
  its prompt to tell the two apart, and answer it late to see what happens after
  the bot's own reply.

## Point the engine at it

Use an empty home for every run:

- OpenCode: `$XDG_CONFIG_HOME/opencode/opencode.json` with a `provider` of
  `"npm": "@ai-sdk/openai-compatible"`, its `options.baseURL` and one model.
- Pi: `~/.pi/agent/models.json` with a provider of `"api": "openai-completions"`.
- Codex: `$CODEX_HOME/config.toml` with a `[model_providers.fake]` of
  `wire_api = "responses"` and `requires_openai_auth = false`, and
  `model_provider = "fake"`.

## Run it through Tako

`launchVerificationServer` in `scripts/control-tako.ts` starts the isolated
server. These variables bring the real program in:

```sh
TAKO_ALLOW_REAL_ENGINES=1
TAKO_EXTRA_PATH=/usr/bin:/bin
TAKO_TEST_INSTANCES='{"real":{"driver":"opencodeGo","displayName":"Real","config":{"cli":"/path/to/opencode2"},"environment":{"HOME":"/tmp/empty-home"}}}'
```

The driver is `opencodeGo`, `codex` or `piAgent`. Make a bot on the instance
`real`, choose the mode in Settings under Permissions, send a message, read the cards from
`GET /api/threads/<id>/messages` and answer with `POST /api/threads/<id>/respond`.

Look at the file or folder the step was about, not only at the card: a card can
be right while the step never ran, or ran before the answer.

Try each of these at Ask and at Auto, with a yes and a no: a command, a file
change in the chat's folder by relative path, one outside it, a second change of
the same file after "Always allow", a command inside an OpenCode 2 `execute`
script, and a step of a helper that is still working after the bot replied.
