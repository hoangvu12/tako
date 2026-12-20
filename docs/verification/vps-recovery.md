# VPS startup and transport recovery

Run the isolated regression fixtures:

```sh
pnpm exec vp test run apps/server/vps-routing.test.ts apps/server/vps-computer.test.ts apps/server/vps-computer.runner.test.ts apps/server/vps-ssh.test.ts apps/server/vps-container-mcp.test.ts apps/server/mcp-bridge.test.ts apps/server/vps-inventory.test.ts apps/server/kill-tree.test.ts
```

`apps/server/vps-routing.test.ts` launches the real server and a fake engine in a temporary home.
Only Docker/SSH are replaced with fixture executables. It holds a screenshot beyond
the old five-second lock deadline, sends a message in both Cloud and Auto, then
releases the screenshot. Both turns must complete with the correct VPS tools mounted.
The old implementation fails both cases with “the VPS is being prepared.”

The same real-server fixture reuses existing containers with customized resource/OOM settings and an
operator restart policy, or unlimited budgets and the legacy `no` restart policy. Status must report
ready, Cloud and Auto turns must receive the existing VPS computer, and the Docker log must contain no
create, remove, start, stop or settings-reset command. Resource and restart settings are creation
defaults; ownership, image, network, mount and isolation checks remain required.

The other fixtures cover:

- Concurrent preparation shares one operation; an already-ready computer is checked once.
- An already-running desktop validates image and container in parallel, followed by one exec that checks driver
  version, socket status, health and desktop access in order. A failed step stops that exec. The transport fixture
  models 100 ms per command and requires readiness in two round trips instead of six sequential calls.
- Concurrent bot creation on one host shares image, network and isolation preparation. A later creation rechecks
  the host fence; separate hosts and failed retries never reuse one another's preparation.
- Concurrent status polls and previews share inspection, without caching pre-stop state.
- Preview and desktop-readiness waits stay bounded, including process cleanup time.
- Stop/Delete remain serialized, and failed preparation releases the next retry.
- Real disposable processes simulate Docker with a stubborn SSH child. Timeout and
  stdin failure must reap the owned child, leave an unrelated detached process alone,
  and allow the next command to succeed.
- OpenSSH parses paths with spaces and long data directories without contacting a VPS.
- The bot's MCP transport and watchdog use the same SSH settings as the preview.

These fixtures do not prove a customer's network, remote Docker daemon, or actual Cua
desktop is healthy. They require no real VPS, Docker daemon, provider key, or live app data.
The existing [cloud preview fixture](cloud-preview.md) covers renderer error/retry behavior.

## Shared desktops and VPS-only routines

```sh
pnpm exec vp test run apps/server/team-computers.test.ts apps/server/team-computer-vps.test.ts apps/server/routes/computers.test.ts apps/server/routes/computer-frames.test.ts apps/server/routes/computer-usage.test.ts apps/server/computer-frames.test.ts scripts/testing/team-computers-fixture.test.ts
pnpm exec vp test run apps/server/vps-routing.test.ts -t 'shares one VPS|explicitly cloud-targeted|cleans up shared VPS'
```

These checks preserve named desktop identities and sharing acknowledgements while
routing their resources through the workspace's default VPS alias. Auto members
share one container and one desktop lock, including members with legacy provider
selections. Explicit computer destinations remain separate, and a bot outside the
assigned section does not inherit the desktop. Human control uses the shared
owner key; snapshots contain no lease secret and a different lease cannot release
its holder. Ready-only remote joins return the authenticated viewer URL and
recheck session and hold state after opening the tunnel.

The real-server fake-Docker fixture starts two teammate turns with distinct
capabilities, proves contention on their shared desktop, and refuses assignment
and host changes during those turns. It also runs an explicitly cloud-targeted
routine on the VPS without a separate computer-provider account. Failure and
cancellation checks cover a missing shared container and Stop during a held
readiness inspection, ensuring no late wake or permanent busy record.

`scripts/testing/team-computers-fixture.test.ts` uses the standard verification launcher with
owned Docker/SSH executables and a loopback RFB server. The preview helper uses
that same fixture through the launcher's existing loopback machine contract.
Neither helper can invoke the host Docker daemon or contact a real VPS.

## Local startup and the private desktop bridge

```sh
node --test apps/desktop/local-startup.node-test.mjs
```

Local IPC waits on the same pending boot and times out without cancelling it; a page
at a guessed local port gets no private desktop bridge until the server confirms it.

## Sleeping and waking an idle VPS computer

```sh
pnpm exec vp test run apps/server/vps-idle.test.ts apps/server/vps-idle.e2e.test.ts scripts/control-dusk.test.ts
```

The default idle window is ten minutes. Settings may select five, ten or thirty
minutes, or turn automatic sleep off. Each owned desktop has one timer keyed
by its snapshotted SSH alias and owner, including a computer shared by several
bots. Only computer actions, manual wake and handing control back renew it.
Observing an already running computer arms its first window after a restart;
later status and preview requests leave that deadline alone.

Fake-clock checks cover active GUI work and human holds, changed assignments,
activity arriving during stop inspection, replacement container identities,
configuration changes, shutdown and bounded retries after an unreachable
daemon. Three failed stop attempts wait for new activity before trying again.

The standard isolated launcher runs the real server with owned Docker/SSH
fixtures. Its explicit `DUSK_TEST_VPS_IDLE_CLOCK=1` hook shortens nonzero windows
to 750 ms only in a disposable home. The API fixture proves read-only status
and screenshot traffic cannot keep a computer awake, a person's hold protects
it until handback, Stop ends an active GUI lease, and a later bot turn or manual
wake starts the same stopped container. It verifies no removal, rebuild or
replacement. Server logs and bounded action/state evidence remain at the paths
printed by the tests. These checks use no live VPS or user data.
