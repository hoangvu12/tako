# External runtimes

Run against disposable servers and repository-owned fake engines only:

```sh
pnpm exec vp test run apps/server/external-runtime.test.ts apps/server/external-runtime.e2e.test.ts
pnpm exec vp test run apps/server/comms.test.ts apps/server/peer-allowlist.e2e.test.ts apps/server/drivers/agents-proxy.test.ts
pnpm exec vp test run apps/server/workspace-backup.test.ts
```

An external runtime is a bot's engine the server did not spawn (a Hermes
gateway, a Slack bot, an OpenClaw session) holding a standing agents
capability from `external-runtimes.json` for one pinned thread
(docs/self-hosting.md, "A bot that also runs outside the server"). It drives
the bundled MCP stdio bridge, `apps/server/drivers/agents-proxy.ts`, with
`TAKO_EXTERNAL_RUNTIME=1`. The bridge offers the one tool surface every turn
gets. The server accepts only `GET /api/internal/agents` (`list_bots`) and
`POST /api/internal/message-bot` (`message_bot`) with that capability; every other
internal route answers 403.

What it writes counts as coming from outside, never as the person's words. It runs
in a background chat of the other bot. The answer is a message in the pinned
thread, like any other bot's.

The end-to-end fixtures use `launchVerificationServer`, a fresh home/data
directory and the fake Claude engine. They prove:

- Unknown/replaced credentials and impersonated bot/thread/depth claims fail.
- A revoked slow-body request cannot start a teammate.
- Explicit thread bindings survive sidebar selection; deleted or foreign
  bindings fail instead of adopting another conversation.
- The real MCP stdio bridge can list bots and write to one from the same
  long-running process. Other internal routes remain unavailable.
- A message whose key is taken back while it is on its way is not sent.
- It lands in a chat beside the other bot's own.
- Backup export omits credentials, restore preserves destination credentials,
  and archives containing those credential paths are rejected.

The shared fixture retains its server log; the main fixture prints an adjacent
`.external-runtime.json` request/status record.
Cleanup stops only owned processes and removes only their temporary data.

This proves the local server and bundled bridge, not a live Hermes/Slack/Telegram
deployment, real provider billing, or remote network reachability. An operator
must configure the external client with the same pinned thread and a private
token; the feature does not provision that client or sync its filesystem.
