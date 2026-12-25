# How Tako is released

**Forked from [DuskBotAI/duskbot](https://github.com/DuskBotAI/duskbot)** at
upstream 0.2.48.

A personal, noncommercial fork of dusk bot for one person's own devices.
`main` holds upstream's full history with the fork's changes as ordinary
commits on top. The fork goes its own way and no longer merges upstream.

dusk bot is licensed under the PolyForm Noncommercial License 1.0.0
([LICENSE](../../LICENSE)):

> Required Notice: Copyright 2026 dusk bot. Commercial use requires a separate license: https://dusk.bot/license

Every release carries that file. Use these builds only for personal,
noncommercial purposes.

The `patches` branch holds the earlier setup, where each build was
assembled from upstream plus a patch queue. It is kept for its history.

## The fork's own files

- `.github/workflows/release.yml`: the release run. Upstream's workflows are
  left out of this repo: some run on a push to main or on a release, and
  would publish under this repo.
- `.github/workflows/check.yml`: runs one command on a branch, by hand.
- `.github/actions/install`: in each job, installs dependencies.
- `.github/release/server-image.sh`: builds, starts, uploads and tags the
  server's Docker image.
- `.github/release/check-license.py`: fails unless an artifact carries
  `LICENSE`.

## How a release is made

`release.yml` runs on demand (Actions → release → Run workflow; tick *force*
to rebuild unchanged code).

1. The version is the one in `package.json`: raise it there before each
   release. A version is released once. If the code is unchanged since the
   last release, the run stops.
2. The repo's checks run: locale check, lint, typecheck, every vitest
   file on Linux in 14 shards, the broker and Electron tests, and the
   packaged-server test.
3. In parallel, the Windows installer and portable zip (unsigned), the Linux
   server package (`duskbot-<version>.tgz`) and the Android app are built.
   The server package is installed and started, and each artifact is
   checked for `LICENSE`. The server's Docker image is built and started on
   amd64 and arm64, and uploaded without a tag.
4. Only when every job but the Mac build passed, the image is tagged
   `ghcr.io/hoangvu12/tako:v<version>`, then the release `v<version>` is
   published and marked latest, with the commits since the last release as
   its notes.
5. The release's `latest.json` is signed with the `DUSK_RELEASE_SIGNING_KEY`
   secret and copied into the `feed` release, which installed apps and
   servers update from. Last, the image's `latest` tag moves to this version.
6. The Mac app joins the release when its build ends: its files are added,
   and `SHA256SUMS` and `latest.json` are written again with them. Until
   then a Mac app that checks for updates finds none for it in the release.

A run on a `check/*` branch with *publish* off tests without releasing. It
leaves out the Mac app unless *mac* is ticked; a release always builds it.

## Notes

- Builds are unsigned, so Windows SmartScreen may warn on the installer.
