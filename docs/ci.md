# CI

- `ready.yml` runs on a push to `ready/<name>`: guards, languages, lint, types, the rule tests and the tests that import
  what the branch changed. A test that starts the whole server as its own program imports nothing, so only the full
  suite runs it.
- `check.yml` runs one command on one branch or commit, started by hand.
- `nightly.yml` runs every check, builds every package and, when asked to, publishes the release.

## Checking main locally: `pnpm test:main`

While GitHub Actions is off, `pnpm test:main` (scripts/test-main.mjs) is how an agent or the coordinator checks main's
health: the locale check, lint, `pnpm typecheck:tsc`, `check:electron`, the dashboard's and phone app's typechecks and page
tests, the whole root vitest suite (`DUSK_VITEST_WORKERS`, default half the cores up to 6), the broker's workerd tests
and the node --test suites (electron and deploy). Every step runs even after one fails; logs go to
`.dusk-scratch/test-main/<step>.log` and the end lists each step and the failing test names. `--only=lint,vitest`,
`--skip=vitest` and `--list` pick steps. It leaves out the production builds, packaging and the e2e smokes. Run it in a
worktree with its own `pnpm install`, never one that links the owner's node_modules (the suite's Vite servers keep their
own caches, but vitest's cache still lives there).

## Vitest shards

The slowest shard sets how long a release waits. `nightly.yml` runs the suite
on Linux in sixteen shards.

**Files at once.** A Linux shard runs four files at a time
(`DUSK_VITEST_WORKERS`), one for each of the runner's vCPUs.
Most of a shard's time is waiting on real servers and fake engines: one file at
a time it took 16 minutes with the machine 70% idle, and four at a time 5.
Without `DUSK_VITEST_WORKERS`, a run on Linux takes up to four files at a time, by
its core count; Windows and macOS shards still run one file at a time. So
that files side by side never share a port, each worker picks from its own
(`apps/server/testing/worker-port.ts`); a test that picks a port some other way can
meet another file's. Files side by side share the CPU, so test and hook
timeouts double then, as on Windows (`apps/server/testing/host-timeout.ts`).

**Which files run where.** Linux runs every file. Most e2e files drive
dusk bot's own logic through a real server and fake engines, which is the same on
every OS, and they were 70% of a Windows shard's time, so only Linux runs
them: the Windows and macOS shards set `DUSK_VITEST_E2E=host`, and
`vite.config.ts` then leaves out every e2e file not listed in
`scripts/testing/host-e2e.ts`. The list keeps an e2e file on every host when
it has a test that never runs on Linux (Auto on the person's own desktop, the
built-in Mac voices) or depends on the OS (PowerShell and Windows process
trees, junctions, a running process's folder, Windows paths, Chrome behind the
egress gate). Every unit and API test file runs on every host. A new e2e file
with a test Linux skips fails `scripts/testing/host-e2e.test.ts` until it is
listed. The packaged-server, browser identity and browser driver jobs are
separate and unchanged.

**Balance.** Vitest's own `--shard` deals out equal numbers of files, and in
October 2026 that put three of the four slowest e2e files in one shard.
`scripts/testing/duration-sequencer.ts` deals the files out by recorded time
instead, slowest first, each to the shard with the least time so far. The
times are `scripts/testing/vitest-shard-weights.json`: for each platform
(`linux`, `win32`, `darwin`), each file's median seconds on that platform's
runners, for every file over five seconds and every e2e file. A file not in it
counts one second, or the median e2e time if it is an e2e file. Every file
still runs exactly once, and each shard job logs a `duration-sequencer:` line
with its share.

Refresh the times from a few recent nightly or manual runs (they have all
three platforms) when shards drift apart:

```sh
node scripts/testing/update-shard-weights.mjs --run <run id> --run <run id> --run <run id>
```

To reproduce a failing Vitest job locally:

1. Use the checkout revision shown in that job's log and install its locked
   dependencies with `pnpm install --frozen-lockfile`. A PR's CI checkout may
   be a merge commit rather than the branch tip.
2. Use the same OS. Shard weights are platform-specific, so Windows shard 3
   and Linux shard 3 do not contain the same files.
3. Copy the expanded command from **Run tests**, including any file filters
   and the complete `--shard=n/count` fraction. Copy its `DUSK_VITEST_E2E`,
   `DUSK_VITEST_SUBSET` and `DUSK_VITEST_WORKERS` environment values too. On a CI VM, the static job
   contains each shard's output in a `vitest (ubuntu-latest, ...)` lane's
   log group; the lane uses the same matrix values.

For example, a full Windows shard 3/8 uses PowerShell syntax:

```powershell
$env:DUSK_VITEST_E2E = "host"
$env:DUSK_VITEST_SUBSET = ""
pnpm exec vp test run --shard=3/8
```

The full Linux shard 3/8 uses a POSIX shell:

```sh
DUSK_VITEST_E2E=all DUSK_VITEST_SUBSET= DUSK_VITEST_WORKERS=4 pnpm exec vp test run --shard=3/8
```

A run of a chosen few files sets `DUSK_VITEST_SUBSET`, which suppresses the
warning about missing weighted files; the command's file filters select the
tests. With `changed` the rule tests in `scripts/testing/rule-tests.ts` are
left out, because `ready.yml` runs those in a job of their own.

Deleting or renaming a test file in the weights fails
`scripts/testing/duration-sequencer.test.ts` until its entry is removed or
refreshed. A refresh moves some files to other shards; a failure that appears
only after one is a real ordering dependency between test files.

## Browser driver (S4)

`browser driver S4 (<os>)` runs the dusk-cdp conformance suites
(`apps/server/browser/cdp/s4-*.e2e.test.ts`) against real Chrome: snapshots across
out-of-process frames and closed shadow roots, every action, dialogs,
downloads, popups and tabs, both evaluation worlds, waiting, the calibrated
identity against the headed browser and across page, worker, service worker,
frame and request headers, Chrome exiting after its controller is killed, and
the latency targets. Each suite records every CDP command its browsers were
sent and fails on `Runtime.enable`, `Runtime.addBinding`, `Console.*`,
`Debugger.*`, `Profiler.*` or an evaluation in the page's own world that the
test did not ask for. The unit tests in the vitest shards hold the same rule
without a browser: the method guard refuses those methods and no driver
source names them.

The same job runs the new browser's suites on that Chrome:
`apps/server/browser/checklist.e2e.test.ts` (the design's checklist items the
browser service owns: tools and refs, sign-ins kept across a restart of the
browser, erase and temporary profiles, uploads, downloads, dialogs, popups,
HTTP sign-in, a person's hold, restart and idle close) and
`apps/server/browser/viewers/viewers.e2e.test.ts` (the page filling the viewer
at the screen's device scale, resizes, presets, acknowledged frames, a
scroll ending on a sharp frame, and the phone's v1 live view against its
golden from agent-browser), `apps/server/browser/passkey-wall.e2e.test.ts` (a
sign-in shaped like Google's that stops at a passkey or a security key: the
bot's notice, the request ending at once as unavailable, Try another way, the
options and a code, and no passkey registered) and
`apps/server/browser/viewers/stream-v2.e2e.test.ts`
(the panel's WebSocket stream through its routes: a 1600x1000 panel getting a
1600x1000 page and 3200x2000 frames on a 2x screen, the page's file picker
answered by an upload, a dropdown list drawn by the viewer, a download served
to it, the page's cursor and copied text).

- The job uses the runner's installed Google Chrome (`DUSK_CDP_E2E=1`) on the
  same platforms as the vitest shards: Linux, and Windows where a PR runs it,
  on PRs, all three in the full lane. Pushes to main and merge groups leave it
  out. Linux runs
  under Xvfb so the headed-identity case has a display.
- On Linux it then builds the server image's `runtime` stage and runs the
  suites inside it as a non-root user against the image's Chrome for
  Testing, with `DUSK_BROWSER_SANDBOX=0` because the image has no setuid
  sandbox helper yet.
- It is advisory, outside the `CI` gate, until it has run green for a while.
- The latency targets hold wherever Chrome itself can meet them. The suite
  also times Chrome alone in the same run (the same binary started bare and
  showing a page; a frame and the same mouse events with none of the driver's
  checks), and where Chrome alone is slower, as on GitHub's macOS VM (0.7-1.5
  s to start, 60-75 ms to click, against 0.3 s and 33 ms on a Mac), the driver
  may add only its budget to that.
- On macOS the job locks the runner's Google Chrome app before the suites and
  fails if its version changed: the image's Chrome is older than Google's
  release, and the GoogleUpdater it starts swaps the new version into the app
  about a minute and a half after Chrome first runs, in the middle of the
  suites.
- Locally: `DUSK_CDP_CHROME=<chrome executable> pnpm exec vp test run
  apps/server/browser/cdp/s4- apps/server/browser/checklist.e2e apps/server/browser/passkey-wall.e2e
  apps/server/browser/viewers/viewers.e2e apps/server/browser/viewers/stream-v2.e2e` (or
  `DUSK_CDP_E2E=1` for the installed Google Chrome). Without either the suites
  skip. `DUSK_CDP_TEST_TMP` moves the throwaway profiles.
- `pnpm bench:browser-stream` measures the panel's stream on the installed
  Google Chrome with this computer's display: frame and page sizes, input to
  photon, frame rate, bytes and CPU. It is not part of CI.

## Flaky tests and Windows timeouts

Known flaky tests are listed in `scripts/testing/ci-retry-list.json`: file,
full test name (describe blocks and test joined with ` > `), owner, the
evidence, the date it was listed and the date it expires. In CI only (`CI=true`), the repo's
vitest runner (`scripts/testing/ci-retry-runner.ts`) gives each listed test
two retries; nothing else is retried, and local runs never retry. Retries
are bounded per file: once a listed test fails all three attempts, that is a
real failure, and the file's later listed tests get no retry. Otherwise a
regression that breaks a whole fixture (six listed tests share
`apps/server/delta-context.e2e.test.ts`) would triple their wall time and push the
Linux shard past its 25-minute cap, and a timed-out job loses the failing
tests' annotations and this summary. The cost: a real flake listed after a
broken test in the same file is not retried in that run. A listed
test that needed a retry is written to the job's summary as SHAKY with its
first error and raised as a warning annotation
(`scripts/testing/ci-retry-summary.mjs`), so a flake that passed is still seen.
An expired entry gives no retry. Fix the test, then delete its entry;
`scripts/testing/ci-retry-list.test.ts` fails on an entry whose test no longer
exists, and on an entry past its `expires` date, so the list cannot grow
forever: fix the test, or renew the entry with new evidence and new dates.
New entries get 14 days.

A red test that is not listed keeps its job red. The job runs what was red once
more (`vp test run --last-failed`) and says SHAKY in its summary when that is
green: a sign to look for the cause, never a pass. Once a day the `shaky`
workflow runs every listed test 20 times on main without retries and writes
how often each was red.

To find candidates, run
`node scripts/testing/ci-retry-candidates.mjs --repo <owner/repo> --since <date> --until <date>`
(read-only, through `gh api`): it reads every rerun's earlier attempts and
lists the tests that failed and then passed on a later attempt of the same
commit, apart from cancelled runs, summary gates and setup failures, and
proposes entries for the unlisted ones seen on at least two commits.

Windows runners run the suite about 1.45x slower than Linux. Every test and
hook timeout doubles there (`apps/server/testing/host-timeout.ts`): the defaults in
`vite.config.ts`, and a test's own timeout written as `hostTimeout(ms)`. Linux
and macOS keep the strict numbers, such as the 120 s budget for the
3,000-file checkpoints test.

The packaged-server smoke asks the OS for free ports (listen on port 0)
instead of picking them at random: a random pick inside a range Windows
reserves failed with `listen EACCES 127.0.0.1:497xx`.
