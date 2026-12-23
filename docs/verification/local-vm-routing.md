# Local VM routing

A turn mounts its bot's computer MCP and prompt after claiming a target-scoped
lease. Setup cancellation and terminal cleanup release the lease and setup
ownership. Timed-out or stalled providers keep the desktop through the existing
interrupt grace period; the fallback then removes lease bookkeeping before
releasing the bot. Computer capabilities are bound to the exact VM claim and
stop working on expiry.

## Opt-in isolated acceptance

Prepare the managed desktop image on an explicitly selected Podman test machine.
Build the renderer (`node node_modules/vite/bin/vite.js build`), set
`DUSK_VERIFY_PODMAN` to the absolute executable path and `DUSK_VERIFY_MACHINE` to that connection,
then run:

```sh
node --experimental-strip-types scripts/verify-local-vm-routing.ts
```

The launcher creates a temporary home, data directory, explicit loopback server
and fake Claude engine. It grants that fixture access to the selected engine,
creates only fixture-specific desktop targets and removes them afterward.
Do not substitute a live application URL or data directory. The JSON receipt
records the exact MCP target for each bot, the computer-off case, and
revocation of each settled bot's computer capability. It is written to
`.dusk-scratch/verification-logs/local-vm-routing.json` only after cleanup succeeds.
The script removes the previous dump before every send and requires every turn,
including computer-off, to settle. Cleanup errors fail the run.

This fake-engine fixture proves routing, not model-driven clicks or screen
streaming. Firefox sandbox compatibility and Japanese guest fonts are separate
changes. Full repository coverage is provided by PR CI; this local recipe is
targeted.

Direct-turn regressions additionally send two different requests through a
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
pnpm exec vp test run apps/server/chat-vps.e2e.test.ts apps/server/host-lazy-claim.e2e.test.ts apps/server/runtime-roots.e2e.test.ts apps/server/vps-routing.test.ts apps/server/local-vm-lease.test.ts
```

The test-only Node loader in `apps/server/testing/local-vm-hooks.mjs` replaces
container status and watchdog timing inside that child process. Production
launchers never import it. No provider or live desktop is used by these tests;
the opt-in Podman acceptance above covers real routing.
