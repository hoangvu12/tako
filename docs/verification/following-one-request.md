# Following and stopping one request

`capabilities.guardedRequests: 1` in `GET /api/health` advertises two loopback/admin
routes for the message sent with a given `sendId`. They do not grant a new paired-client permission or weaken Ask mode.
On a hosted workspace, where session-less loopback is only a service, these
are among the few routes it keeps
([shared-workspace trust](shared-workspace-trust.md)).

- `GET /api/bots/:botId/requests/:sendId?threadId=...` returns
  `messageId`, `activeLeafId`, `phase`, `activeTurnId`, `executionId`, and
  `messages`. The phase is `working`, `waiting`, `settled`, or `untracked`;
  both execution identifiers are explicitly nullable. Messages contain only
  the exact acknowledged user message through the selected active leaf,
  limited to 500 messages and 1 MiB, with screenshot pixels omitted.
- `POST /api/bots/:botId/requests/:sendId/interrupt` requires the snapshot's
  `threadId`, `messageId`, `expectedActiveLeafId`, `expectedTurnId`, and
  `expectedExecutionId`. Persist these before sending: a retry must not bind
  to a newer execution. Success is `{ "ok": true, "outcome": "stopped" }`.

A changed branch, competing sibling, newer user message, or stale execution
returns `409 guarded_request_changed`. Unproven stop ownership returns
`409 guarded_request_untracked`; an oversized snapshot returns 413. An older
server returns 404. None permits falling back to the ordinary interrupt route.
The execution ID fences even the setup interval when the provider turn ID is
still null. A settled request is not reported as stopped, and an uncertain or
replayed stop is not reported as successful.

Provider messages carry server-authored `requestMessageId`. Chief coordination
returns inherit the original coordinator generation; reviewed team-setup
returns bind to the original card's user ancestor, not the latest human turn.
Unknown continuation paths remain `untracked`. A final requires the latest
provider execution's successful terminal reply, never an earlier delegation
acknowledgment. `turnSucceeded` persists that distinction; `requestCancelled`
on the original user message prevents a restart reviving an old result.
The original message's durable `requestPending` fence is cleared only after a
successful final and all request dependencies settle. A process that died
while awaiting teammates, or a failed coordination root that never resumed,
cannot reinterpret its old handoff as completion.
Display-only activity receipts need not carry provider provenance.

Pending permission, question, connection, credential, or team-setup cards and
outstanding coordination report `waiting`, including while the provider itself
is idle. This is not a full approval-data API: tool summaries may be incomplete,
and authoritative review still belongs in the workspace. Stop cancels future
returns to this conversation and unstarted teammate work. Already-running
teammates can finish; it is not a recursive rollback or a promise to stop their
tools.

Run the isolated request/continuation checks:

```sh
pnpm exec vp test run apps/server/guarded-requests.test.ts apps/server/direct-coordination.e2e.test.ts apps/server/direct-coordination-follow-up.e2e.test.ts apps/server/team-setup.e2e.test.ts apps/server/turn-dispatch-guard.test.ts apps/server/request-auth.test.ts
pnpm exec tsc -p apps/server/tsconfig.json --noEmit
```

These checks include immutable Stop targets, the null-provider-ID setup race,
detached final/card ancestry, foreign human turns, real gated Chief delegation,
reviewed bot creation and continuation, and refusal to reuse an initial handoff
after a failed resumed turn or failed coordination root. All providers are
isolated fakes.
