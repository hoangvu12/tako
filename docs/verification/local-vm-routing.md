# Local VM routing

A turn claims its bot's desktop with the first computer call, under a target-scoped
lease. Setup cancellation and terminal cleanup release the lease and setup
ownership. Timed-out or stalled providers keep the desktop through the existing
interrupt grace period; the fallback then removes lease bookkeeping before
releasing the bot. Computer capabilities are bound to the exact VM claim and
stop working on expiry.

Direct-turn regressions send two different requests through a
Local VM-pinned conversation while the bot default is Cloud, checking the
actual MCP descriptor, prompt, matching preview surface, and capability expiry.

Chat-driven selection discovers ready, startable and provisionable destinations
without mutating them. Selecting a new target ends the old turn, blocks its
previous capabilities and resumes the request with fresh tools. Current VPS
selection coverage in `apps/server/vps-routing.test.ts` checks starting a stopped
container and creating a missing one only after selection. Shared VPS routing,
turn locks, outsiders and human-control leases are also exercised there; see
[shared-computer verification](computer-wait.md) for the exact scope.

A stopped Local VM is not destructively rebuilt to make selection succeed.
Every engine keeps its selected model while its computer tools target the
user's own VPS; there is no paid desktop agent runner.

Run the regression coverage without a container engine:

```sh
pnpm exec vp test run apps/server/chat-vps.e2e.test.ts apps/server/runtime-roots.e2e.test.ts apps/server/vps-routing.test.ts apps/server/local-vm-lease.test.ts
```

The test-only Node loader in `apps/server/testing/local-vm-hooks.mjs` replaces
container status and watchdog timing inside that child process. Production
launchers never import it. No provider or live desktop is used by these tests.
