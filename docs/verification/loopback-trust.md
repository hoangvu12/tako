# Loopback trust, who may answer a card, decision log

Every bot's shell runs on the server as the same user, so "a request from
127.0.0.1" need not mean "the owner". These checks pin how far such a request
is trusted and what a card's answer records. The operator-facing
description is in [self-hosting](../self-hosting.md#loopback-trust-owner-or-service).

## Sub-features

- **Loopback trust.** At start-up the server logs `local requests: owner
  trust (…)` or `local requests: service trust (…)`. A self-hosted server defaults to `owner`.
  `TAKO_LOOPBACK_TRUST=owner|service` overrides (anything else means
  `service`); the desktop app always keeps `owner` behind its per-launch
  capability. Under `service` a session-less loopback request may use only
  `SERVICE_ALLOW` (`apps/server/request-auth.ts`): health, who-am-I, edition,
  brand, the bot list, thread messages, attachments, new threads,
  the exact request fence and its stop, withdrawing a queued line,
  `POST /api/threads/:id/respond` (decline only), and the bots' capability
  routes under `/api/internal/*`. Everything else answers 403.
- **The CLI under service trust.** `tako serve` hands the server it
  starts a per-launch secret over the server's stdin; that secret opens
  `/api/auth/pairing` for that CLI alone, so `serve` still prints the first
  pairing code, and if a code is refused anyway it says why and keeps the
  server running. Later `tako pair` and `tako sessions` are
  refused with an explanation. A browser on an SSH tunnel gets the sign-in
  page, not an app whose every admin call fails.
- **Who may answer a card.** Any signed-in device, and the owner on this machine.
  A `service` caller may only decline, and a chat-only device cannot save what
  came in from outside or review shared memory. This applies to both respond
  routes and to "always allow". It adds no card, prompt or gate: the provider
  CLI's own approval is the card.
- **Who answered.** Each card a person or service settles records
  `card.answeredBy` (`{kind:"session", name}`, `{kind:"loopback"}` or
  `{kind:"worker"}`), and its `user-approved` / `user-denied` decision row
  records `actor` (session id and device label).
- **Decision log retention.** Rows go to `<data>/decisions/YYYY-MM.ndjson`. A
  month file is deleted once all of it is older than the window (180 days by
  default; `decisions.retentionDays` or `TAKO_DECISION_RETENTION_DAYS`). An
  older server's `decisions.ndjson` and `.1` are still read and age out by
  their last write. `GET /api/decisions?limit=` is unchanged.

## Driving it

```sh
pnpm exec vp test run apps/server/request-auth.test.ts apps/server/decision-log.test.ts \
  apps/server/card-answerers.e2e.test.ts apps/server/cli-service-trust.e2e.test.ts \
  apps/server/decision-log-wiring.test.ts \
  apps/web/src/components/organisms/computers/ServerPairingCard.dom.test.ts apps/web/src/lib/session.test.ts
```

- `apps/server/request-auth.test.ts` runs the worker's calls and a list of admin
  calls through the resolver under each trust level, sessions under
  `service`, the desktop capability overriding `service`, the serving CLI's
  secret opening the pairing route and nothing else, and the start-up choice.
- `apps/server/card-answerers.e2e.test.ts` boots a server with the fake ACP
  engine asking permission every turn: under `TAKO_LOOPBACK_TRUST=service` a
  session-less caller cannot approve (or use the bot-scoped route)
  but can decline. Each answer's decision row and card name who
  answered.
- `apps/server/cli-service-trust.e2e.test.ts` runs the real `tako serve`
  with `TAKO_LOOPBACK_TRUST=service`: it prints a pairing code and keeps
  running, the pairing route refuses every other local caller, and later
  `pair` and `sessions` commands exit with the explanation.

## Not proven here

- Not closed: a bot's shell under `service` trust can still open a thread, stop
  a request and decline a card, and read files its user owns.
- The Settings screens and the sign-in redirect were checked by rendering and
  unit tests, not in Electron or a browser.
