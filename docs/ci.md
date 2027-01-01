# CI

- `ready.yml` runs on a push to `ready/<name>`: guards, languages, lint, types, the rule tests and the tests nearest to
  what the branch changed (`scripts/testing/nearest-tests.ts`): every changed test, then those at most four imports away,
  nearest and quickest first, up to 1,400 recorded seconds, loading not counted. A test that starts the whole server as its own program imports
  nothing, so for each changed server file the five end-to-end tests that most often changed together with it
  (`scripts/testing/changed-together.mjs`) count as one import away, and so does a test in `tests/` whose line of the map
  (`tests/map/map.ts`) names the changed code. When no line names a changed server file, the five basic tests of `tests/` run, and the log says so. A new or changed test in `tests/` also runs on the server of the version before,
  where the log says whether it is red, and then five times on the branch's own; when `tests/base/` changed, every test in
  `tests/` runs three times more, in three jobs beside each other (`scripts/testing/new-tests.mjs`). What this leaves out runs on `main` after the merge.
  A word that only a page shows does not set off the server's tests: when no changed line of the language files is one the server
  can say (`apps/server/server-line-keys.ts`), a test that reaches the language files only through the two server files that read them stays out. A test that
  imports or opens a language file itself, or reaches one through the page's code, still runs, and so do the languages step and `apps/web/src/locales/`. When a line of the
  server changed, or it can't be told (the list itself changed, a file can't be read), the server's tests run. So a server test that
  depends on a page's word in another way turns red on `main` first, after the merge. The step's log says which case it was. The job `which tests` picks the tests and cuts them into one, two, four or eight
  parts by their recorded seconds plus 1.2 seconds for loading each file (`scripts/testing/ready-tests.ts`), so a small
  change takes one machine for its tests and a change with nothing to test takes none. The tests start as soon as they are picked, beside `static and rules`, which
  holds every other step. When the branch changed a file in `apps/desktop`, or one of the
  files outside it that the desktop app's own tests read directly (the step in `ready.yml` names them), `static and rules` also
  runs those tests (`pnpm test:electron`); what they load beyond that is covered by the run on `main`. A red step there does not stop the tests: the `ready` job first
  names what is red in `static and rules`, then says how the tests ended. `main.yml` covers the rest; its test parts are given, so it picks nothing. To run every check and every test on another
  branch, without a build and without the desktop app's own tests: `gh workflow run ready.yml --ref <branch>`.
- `main.yml` runs the same checks and every test on every push to `main`. Pushes that arrive during a
  run wait, and only the newest of them is checked next. When the app changed since the last green commit, it also runs
  one more job: the mail check (`pnpm test:mail`), the desktop app's own tests and the linked-device suites on the
  installed server, each step also when the one before is red. It holds no browser job. Its `static and rules` also checks the types with `tsc`, as the build and the
  release do (`pnpm typecheck:tsc`): the quicker `tsrs` of `pnpm typecheck` lets some errors through.
  GitHub's free plan runs 20 jobs at once for the whole account; main's run leaves five of them for the checks of branches.
  `main.yml` takes the other 15 when no browser pass is running or waiting as it starts: 14 test parts, and one place for
  `static and rules` and then that job, also when `static and rules` is red. While a pass runs
  or waits it takes ten: nine test parts and that one place. Its first job, `last green commit`, starts a browser pass when one is due and then works out the number, so
  the run that starts a pass already takes nine; both numbers are `TEST_PARTS` in `scripts/testing/browser-pass.mjs`. That job holds everything else back, so it checks nothing out: it gets that one script and
  asks GitHub which files differ. A job added to `main.yml` has to wait for another one in the same way.
- `browser.yml` is the browser pass: nine jobs that open the real app in a browser ([below](#app-in-a-browser-suites)). Nothing in it decides to skip, so a
  green pass means that all nine jobs were green. A second pass on `main` waits for the first, a third one takes the place of the waiting one, and a merge never stops one. It starts in three ways:
  - `main.yml` asks in its first job, before its test parts start, and starts a pass on `main` when the app changed since the
    last green pass and no pass was started in the last 6 hours, whatever became of that one. The jobs then run five at a time. The half hour in which main's runs
    have nine test parts so begins with the run that starts the pass, not after it. When the start fails, the tests run all the same, the job shows a warning, and the next run or the clock asks again.
  - `browser-clock.yml` asks the same every hour, for a quiet `main`. It starts nothing while a run of `main.yml` is running or waiting, because a running one asked as it started and a waiting one will.
    `GH_REPO=hoangvu12/tako node scripts/testing/browser-pass.mjs is-due` prints what it would decide now and why, and starts nothing. It fails when GitHub can't compare the commits, where the clock counts the app as changed.
  - By hand, all nine at once: `gh workflow run browser.yml --ref main -R hoangvu12/tako`. Nine beside main's ten leave one place for branches for about 18 minutes, and beside a run of 14 parts none; `-f at-once=5` leaves five beside main's ten. After a red pass and its repair, start one this way; none starts by itself for 6 hours.

  A red browser test is seen up to about seven and a half hours and some 40 merges later: 6 hours between passes, up to an hour until the clock asks on a quiet `main`,
  and the pass's own half hour. When GitHub's clock is late, it takes longer. Rules whose enforcer is a browser test are held on `main` by the pass. `ready.yml` runs no browser test, so whoever
  changes what such a test guards runs that test on the branch, [as described below](#app-in-a-browser-suites).
- What counts as the app, with what its tests read, is one list, `APP` in `scripts/testing/browser-pass.mjs`. `main.yml`, the start of a pass and the release check read it.
  The release check compares with git; the other two ask GitHub, whose list ends at 300 files: from there on, or when GitHub can't compare the two commits, the app counts as changed.
- The languages step of `ready.yml` (`pnpm i18n:check --since <base>`) also fails on a translation whose English line
  changed in a later commit since the base, on a branch and on `main` ([localization.md](localization.md)).
- `check.yml` runs one command on one branch or commit, started by hand.
- `release.yml` runs every check and the desktop app's own tests, builds every package and, when asked to, publishes the release.
  It does not run the browser suites. When it publishes from `main`, its first step (`node scripts/testing/browser-pass.mjs may-release`) needs a green run of
  `main.yml` and a green browser pass, each on a commit after which the app did not change. Otherwise it stops and says which one is missing, the commit of its last green one and what to do.
  Like `main.yml`, it runs a few linked-device suites on the server as people install it (`TAKO_TEST_SERVER_ENTRY` names
  the file to start), because every other test starts the server from its source and can't see a fault that only the built one has.
- Every job restores the packages `main` saved at GitHub, and only `main`'s own runs save them: a branch and `check.yml` save nothing, because GitHub
  keeps 10 GB for the whole repository. With a changed lockfile a job starts from `main`'s newest packages and downloads what is missing.

## Checking main locally: `pnpm test:main`

While GitHub Actions is off, `pnpm test:main` (scripts/test-main.mjs) is how an agent or the coordinator checks main's
health: the locale check, lint, `pnpm typecheck:tsc`, `check:electron`, the dashboard's and phone app's typechecks and page
tests, the whole root vitest suite (`TAKO_VITEST_WORKERS`, default half the cores up to 6), the broker's workerd tests
and the node --test suites (electron and deploy). Every step runs even after one fails; logs go to
`.tako-scratch/test-main/<step>.log` and the end lists each step and the failing test names. `--only=lint,vitest`,
`--skip=vitest` and `--list` pick steps. It leaves out the production builds, packaging and the e2e smokes. Run it in a
worktree with its own `pnpm install`, never one that links the owner's node_modules (the suite's Vite servers keep their
own caches, but vitest's cache still lives there).

## Vitest shards

The slowest shard sets how long a release waits. `release.yml` runs the suite
on Linux in sixteen shards.

**Files at once.** A Linux shard runs four files at a time
(`TAKO_VITEST_WORKERS`), one for each of the runner's vCPUs.
Most of a shard's time is waiting on real servers and fake engines: one file at
a time it took 16 minutes with the machine 70% idle, and four at a time 5.
Without `TAKO_VITEST_WORKERS`, a run on Linux takes up to four files at a time, by
its core count; Windows and macOS shards still run one file at a time. So
that files side by side never share a port, each worker picks from its own
(`apps/server/testing/worker-port.ts`); a test that picks a port some other way can
meet another file's. Files side by side share the CPU, so test and hook
timeouts double then, as on Windows (`apps/server/testing/host-timeout.ts`).

**Which files run where.** Linux runs every file. The packaged-server, browser
identity and browser driver jobs are separate.

**Balance.** Vitest's own `--shard` deals out equal numbers of files, and in
October 2026 that put three of the four slowest e2e files in one shard.
`scripts/testing/duration-sequencer.ts` deals the files out by recorded time
instead, slowest first, each to the shard with the least time so far. The
times are `scripts/testing/vitest-shard-weights.json`: each file's median
seconds on the runners, for every file over five seconds and every e2e file. A file not in it
counts one second, or the median time of the integration and e2e files if it is one of them. Every file
still runs exactly once, and each shard job logs a `duration-sequencer:` line
with its share.

A refresh is due when test files were added, cut, split or became slower or faster by more than a few seconds per part, or
when what a browser job holds changed. Take the three newest green runs of `main.yml` for the test parts and the three newest green
browser passes for the browser jobs, all from after that change; either kind can be refreshed alone. Compare what branches pick before it goes in, as described below:

```sh
gh run list --workflow main.yml --status success --limit 10
gh run list --workflow browser.yml --status success --limit 10
node scripts/testing/update-shard-weights.mjs --run <run id> --run <run id> --run <run id> --pass <run id> --pass <run id> --pass <run id>
```

The passes write `scripts/testing/browser-suite-weights.json` and `scripts/testing/browser-job-seconds.json`, the times of the
browser jobs below. They stay apart from the test parts' times, because a browser suite is skipped there and takes minutes in its browser job.

New times in `vitest-shard-weights.json` also change what `ready.yml` tests: beside the changed tests it takes up to 1,400
recorded seconds, so longer times mean fewer files on a branch. When many times change, compare what it picks for a few
recent commits before and after, and move the limit in `scripts/testing/nearest-tests.ts` in the same commit.

To reproduce a failing Vitest job locally:

1. Use the checkout revision shown in that job's log and install its locked
   dependencies with `pnpm install --frozen-lockfile`. A PR's CI checkout may
   be a merge commit rather than the branch tip.
2. Use Linux, as the runners do.
3. Copy the expanded command from **Run tests**, including any file filters
   and the complete `--shard=n/count` fraction. Copy its `TAKO_VITEST_SUBSET` and `TAKO_VITEST_WORKERS` environment values too. On a CI VM, the static job
   contains each shard's output in a `vitest (ubuntu-latest, ...)` lane's
   log group; the lane uses the same matrix values.

For example, shard 3/6:

```sh
TAKO_VITEST_SUBSET= TAKO_VITEST_WORKERS=4 pnpm exec vp test run --shard=3/6
```

A run of a chosen few files sets `TAKO_VITEST_SUBSET`, which suppresses the
warning about missing weighted files; the command's file filters select the
tests. With `changed` the rule tests in `scripts/testing/rule-tests.ts` are
left out, because `ready.yml` runs those in a job of their own.

Deleting or renaming a test file in the weights fails
`scripts/testing/duration-sequencer.test.ts` until its entry is removed or
refreshed. A refresh moves some files to other shards; a failure that appears
only after one is a real ordering dependency between test files.

## Real Chrome suites

`apps/server/box-login-page.e2e.test.ts`, `apps/server/host/site-block-ladder.e2e.test.ts` and
`apps/server/x-providers/session-engines.e2e.test.ts` start a real Chrome. They run when
`TAKO_CDP_CHROME` names a Chrome executable, or with `TAKO_CDP_E2E=1` for the
installed Google Chrome; without either they skip. `TAKO_CDP_TEST_TMP` moves
the throwaway profiles.

## App-in-a-browser suites

The suites that read `TAKO_UI_E2E`, such as `scripts/testing/right-side.e2e.test.ts`, open the real app in a browser.
`browser.yml`, the browser pass, runs them on `main`, one suite at a time on each machine.
`scripts/testing/browser-suites.ts` finds them by following each test's imports to the file that reads the switch, and
divides them over all nine browser jobs by their times in `scripts/testing/browser-suite-weights.json`; one that is not in it
counts the median. `scripts/testing/browser-job-seconds.json` says what each job holds beside them, counted from its own start: setting up, and a big test in some.
Five of the nine run a big test first. `dead-clicks.e2e.test.ts`, which presses every button, has three jobs, one for the app and two for the chat cards, and
`chat-gallery.e2e.test.ts`, which draws every chat card, has two: `TAKO_GALLERY_PART=2/2` takes every second chat to
press or picture to draw, from the second on.
`scripts/testing/browser-suites.test.ts` fails when a test that opens a browser is in none of these jobs.
`ready.yml` skips the suites, so a green one says nothing about them. Run the ones around a change by hand, on GitHub:

```sh
gh workflow run check.yml -f ref=<branch> -f command='TAKO_UI_E2E=1 pnpm exec vp test run scripts/testing/right-side.e2e.test.ts'
```

A suite that drives the app through agent-browser starts a Chrome that Ubuntu keeps from its sandbox; put
`sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0;` in front of its command.

## Flaky tests and Windows timeouts

Known flaky tests are listed in `scripts/testing/ci-retry-list.json`: file,
full test name (describe blocks and test joined with ` > `), owner, the
evidence, the date it was listed and the date it expires. In CI only (`CI=true`), the repo's
vitest runner (`scripts/testing/ci-retry-runner.ts`) gives each listed test
two retries; nothing else is retried, and local runs never retry. Retries
are bounded per file: once a listed test fails all three attempts, that is a
real failure, and the file's later listed tests get no retry. Otherwise a
regression that breaks a fixture several listed tests share would triple their wall time and push the
Linux shard past its time limit, and a timed-out job loses the failing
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
more (`scripts/testing/repeat-red.mjs`) and says SHAKY in its summary when that is
green: a sign to look for the cause, never a pass. A file with a `beforeAll` is
repeated whole, because its tests may build on each other; of any other file only
the red tests are. Once a day the `shaky`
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
