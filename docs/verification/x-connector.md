# X (Twitter) card

The X card in Apps shows whether bots can search and read X through the
person's own treg key.

## Isolated browser verification

Use an installed Playwright module and Chromium executable, as for the
[Whop fixture](whop.md), then run:

```sh
DUSK_UI_EVIDENCE_DIR=/tmp/dusk-x-connector-evidence \
  node --experimental-strip-types scripts/verify-x-connector.ts
```

It starts a fake-engine server with a loopback stand-in for treg
(`DUSK_TREG_URL`). It drives the real Apps pop-up and checks:

- X (Twitter), opened from the window's search, asks for a treg key and links
  to treg.to when there is no key. The managed install's
  Composio Twitter app, which cannot connect there, is not offered.
- Saving a key tests it at once ("Treg is working ✓ Balance: $4.25."), and
  **Remove key** takes the card back.
- At 390 px wide the pop-up does not scroll sideways.

It saves a screenshot of each state. No real treg key or account is used.
