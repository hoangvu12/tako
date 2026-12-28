# Releasing

For a normal release, run **Actions → Prepare next release → Run workflow** and
choose a patch, minor, or custom version. It opens a tiny version-bump PR;
merging that PR automatically starts **Release** and assembles a draft from the
exact merge commit. Review and publish the draft when it is ready.

The existing **Actions → Release → Run workflow** button remains available for
reruns and recovery. It
builds macOS (arm64 + x64, signed, notarized, stapled), Windows, and Ubuntu
from a single pinned commit, verifies every artifact the way a user would
receive it, and assembles the canonical draft in
[Tako releases](https://github.com/hoangvu12/tako/releases).
Tick **publish** to publish the release immediately, or leave it unticked to
review the draft first.

The workflow refuses to overwrite an already-published version. Manual Release
runs still require `package.json`'s version to be bumped on the selected ref.
A release is rejected if any installer, stable download
name, size, or digest is absent or inconsistent.

## What every release carries

`release.yml` uploads these files:

| File | For |
|---|---|
| `Tako-<version>-arm64.dmg`, `Tako-<version>-arm64.zip` | Mac, Apple silicon: the installer, and the zip the app updates from. They join when the Mac build ends |
| `Tako-<version>-setup.exe`, `Tako-<version>-win-x64.zip` | Windows: the installer and the portable app |
| `Tako-<version>-amd64.deb`, `Tako-<version>-x86_64.AppImage` | Linux x64 |
| `Tako-<version>.apk`, `Tako-<version>.apk.sha256` | Android phone |
| `tako-<version>.tgz` | the server and CLI package (Node 24+, any OS) |
| `tako.tgz` | the same package under a name without a version, so the guides' install command always gets the newest |
| `SHA256SUMS`, `latest.json`, `LICENSE` | checksums, the signed update manifest, the license |

Only the server package has a copy without a version. For every other file, a guide links the
[latest release](https://github.com/hoangvu12/tako/releases/latest) and names the file. The run stops before it
publishes when the README, a guide, the server package's readme or the release notes link a file that is not in
this list (`scripts/guide-links.mjs`); a run with *publish* off checks the same.

For a release assembled by hand:

```sh
node scripts/release-assets.ts 0.2.32 --dir release/gh --pack-cli
gh release upload v0.2.32 release/gh/* --repo hoangvu12/tako --clobber
```

It writes `SHA256SUMS` and `latest.json` (signed with `TAKO_RELEASE_SIGNING_KEY`, else marked unsigned) and prints
every file as ok or MISSING. Its own list is longer than the one above: it also expects Intel Mac files, a copy of each
installer without a version, and block maps, which `release.yml` does not upload.

### What latest.json says

`{ v, version, sha256sums, signature }` as before, plus fields the apps and `tako update` read:
`android: { version, code, url, sha256 }` and `cli: { version, url, sha256 }`. Each `sha256` is that file's
line in SHA256SUMS, whose own hash the signature vouches for.

### Block maps and delta updates

An update fetches only the bytes that changed since the installer the app already has. `release-assets.ts` cuts each
update file (`Tako-<v>-setup.exe`, `Tako-<v>-{arm64,x64}.zip`, `Tako-<v>-x86_64.AppImage`) into
content-defined blocks (`apps/desktop/app-update-blocks.mjs`, about 64 KB each, a sha256 per block) and writes
`<file>.blocks` beside it. It does this right before it writes `SHA256SUMS`, over the final signed files, so the
sums vouch for every map. A release assembled by hand must run it after its last signing step and upload the
`.blocks` files with the installers. `publish-downloads.sh` puts the maps on the downloads repo and
`mirror-release.sh` puts them on dusk.bot.

The app (`apps/desktop/app-update-delta.mjs`) keeps the installer it last downloaded in its `app-update` folder; an
AppImage uses its own running file. On the next update it reads the new file's map from dusk.bot or GitHub and
accepts it only when its sha256 is the one SHA256SUMS lists. It cuts the old file the same way and copies the
blocks both files share. The rest it fetches with single `Range` requests, each block checked against its sha256
before it is written. The finished file must still match the signed sha256 before it is installed. Anything off
falls back to the whole download, which resumes from what the delta already wrote, and nothing is shown to the
person. That covers no old file, no map or a map the sums do not vouch for, a source that ignores `Range`, a bad
block, a full disk or a network that keeps failing.

The Windows installer packs its app archive solid (`nsis.differentialPackage: false`), which makes the download smaller.
Two releases of a solid archive share almost nothing, so a Windows update fetches the whole installer. The release
workflow (`.github/workflows/release.yml`) publishes no `.blocks` files, so today every update fetches the whole file.

## Release notes and the changelog

Changes are written for people as they land: add a line to [`docs/releases/unreleased.json`](releases/unreleased.json)
(`{ text, area: desktop|phone|server|cli|all, issue?, pr? }`, plain words, no em dashes) with the fix. At release time,
on the release branch before tagging:

```sh
node scripts/release-notes.ts 0.2.32 --apply     # --since v0.2.31 --to HEAD by default
```

It writes `release/notes/0.2.32.md` (the GitHub release body: what's new by area with issue and PR links, a downloads
table with every file including the CLI and the APK's version, how each kind of install updates, and every merged PR,
closed issue and uncurated commit folded away) and moves the curated lines into
the changelog (`changelog.json`), which dusk.bot/changelog and the apps' What's new
read. Draft lines from commits stay in the folded part until someone writes them in user words. `release-all.ts`
refuses a version with no changelog entry. `release.yml` does not use this body: its text is
`.github/release/notes/<version>.md` (see [How a release is made](../.github/release/README.md#how-a-release-is-made)).

## Putting a release on dusk.bot

The private repo's release is the canonical record; people download from the public downloads repo and dusk.bot.
After publishing, run on the Mac:

```sh
scripts/publish-downloads.sh v0.1.142            # DRY_RUN=1 first to only verify
```

It downloads the release, checks every installer against the run's signed `SHA256SUMS`, uploads the installers to
the public `hoangvu12/tako` release (stable `/releases/latest/download/` names that
dusk.bot/download links to), then puts `latest.json` and `SHA256SUMS` on dusk.bot through the deployd landing site.
Desktop apps read `https://dusk.bot/releases/latest.json` (every 30 minutes) and accept it only when a pinned release key
signed it.
Every landing or preview deploy first runs `scripts/site-release-files.ts`, which moves the
checkout's `latest.json`, its `SHA256SUMS`, `update-policy.json` and `releases.json` up to the newest release dusk.bot or
the downloads repo announce under a pinned key, so a deploy from a checkout that did not publish the release never
announces an older one. It never moves a file backwards and stops the deploy when neither answers
(`TAKO_RELEASE_SYNC=0` skips it). Commit what it changed.

### The Mac browser part

The Mac installers leave out the bots' browser (agent-browser and Chromium's headless shell, about 92 MB zipped).
`scripts/pack-browser-part.mjs` signs it (ad hoc in the release run), zips it as `<part id>.zip`
(`agent-browser-<engine>_chrome-<version>_darwin-arm64.zip`) and writes the `parts.json` the app ships, pinning the
zip's URL, size and SHA-256. The zip lives on the `browser-parts` release, not on each release, so a cleanup of old releases
never takes it away from apps that have not fetched it yet: the app downloads it on its first open
(`apps/server/app-parts.ts`) from `https://github.com/hoangvu12/tako/releases/download/browser-parts/<part id>.zip`
and uses it only after the size, SHA-256 and every Mach-O's signature check out.

The `mac-desktop` job reuses the published zip when `browser-parts` already has one with that id
(`pack-browser-part.mjs --reuse`), and packs a new one otherwise. `publish` uploads a new part before it creates the
release (`.github/release/browser-parts.sh`), and stops when the release already holds different bytes under
that name, since shipped apps pin its SHA-256. Windows and Linux carry no browser; Linux carries `agent-browser` alone.

### How the Mac app updates itself

`apps/desktop/app-update.mjs`, packaged Mac builds only:

1. Every 30 minutes (plus up to 10 minutes of jitter, the first 20 seconds after start, and 30 seconds after a wake), reads `latest.json` from the `feed` release, checks its signature, and when the version is newer reads
   that version's `SHA256SUMS` and checks it against the sha256 the signature vouches for.
2. Downloads `Tako-<version>-<arch>.zip` from the version's release
   (`https://github.com/hoangvu12/tako/releases/download/v<version>/...`) into
   `~/Library/Application Support/<app>/app-update/` and checks it against `SHA256SUMS`.
3. Hands the zip to Electron's `autoUpdater` (Squirrel.Mac) through a feed on `127.0.0.1` at a random path, open only
   for that one download. Squirrel.Mac unpacks it and refuses it unless it is signed with the same Developer ID as the
   running app.
4. The sidebar shows "restart to update". The update installs when the person clicks it, when they quit, or at a quiet
   moment: the screen locked or nobody used the Mac or typed in the app for 10 minutes, and nothing running on this
   computer's server (a turn, a routine, a move, a sign-in) or in a Live call.

Anything that fails on the way, and every build that is not Developer ID signed (`codesign -dv` names no
`Developer ID Application` authority and team), falls back to the old behaviour: one notification per version that
opens that version's release on https://github.com/hoangvu12/tako/releases (`apps/desktop/update-notice.mjs`). A Windows install and an AppImage install their own updates
the same way (`apps/desktop/app-update-windows.mjs`, `apps/desktop/app-update-linux.mjs`); a .deb keeps that notification.
Every self-installing platform fetches its update as a delta when it can (see "Block maps and delta updates").

What is needed once the Apple certificate exists:

- The `MAC_CERT_P12_BASE64` / `MAC_CERT_PASSWORD` and notarization secrets below, so the release job signs, notarizes
  and staples. The zips the job makes (`ditto -c -k --sequesterRsrc --keepParent` on the stapled app) are already what
  Squirrel.Mac takes; nothing else in the build changes.
- Every release after the first signed one must be signed with a certificate from the same team: Squirrel.Mac compares
  the new app's designated requirement with the running one's. A new certificate from the same team is fine; another
  team means one manual download.
- Builds people installed before the certificate (unsigned or ad hoc) cannot update themselves: they get the
  notification once and need one manual download of a signed build. From then on updates install themselves.
- Check one release end to end on a Mac: install version N from the dmg into `/Applications`, publish N+1, wait for the
  first check (2 minutes after start) or restart the app, and see "restart to update" appear. The log
  (`~/Library/Logs/<app>/`) says `app update: <version> is ready`.
- The app must run from a folder the person can write to (`/Applications` for an admin, or `~/Applications`).
  Squirrel.Mac cannot replace an app run from the dmg itself or one macOS translocated; those report an error in the
  log and keep the notification.

### Until the Mac build is notarized

Without `MAC_CERT_P12_BASE64` the release job builds the Mac app ad-hoc signed (`-c.mac.identity=-`) and skips
notarizing and stapling. macOS stops a downloaded dmg the first time, so the site's `releases.json` has
`"macNotarized": false`: dusk.bot/download leads with `curl -fsSL https://dusk.bot/install-mac | sh`
(served by the site), which downloads this Mac's zip with curl (no quarantine flag),
checks it against the release's `SHA256SUMS` (whose hash the signed `latest.json` carries), installs it into
`/Applications` and opens it, and shows the three Open Anyway steps for the dmg. These builds cannot update themselves
(see above). Once the certificate is in, set `"macNotarized": true` and the page goes back to the dmg alone.

## Why the gates exist

Each verification step in `release.yml` maps to a real incident from the
hand-cut releases (0.1.15–0.1.25): stale build output breaking the code
signature, a bare import killing the packaged server on launch while every
check stayed green, helper paths resolving outside the app after bundling,
stapling silently invalidating every published hash, and a finished release
sitting invisible as a draft. Don't remove a gate without reading the comment
above it.

## One-time setup: release secrets

Set these in **Tako → Settings → Secrets and variables → Actions**.

The **Prepare next release** workflow also needs
**Settings → Actions → General → Workflow permissions → Allow GitHub Actions
to create and approve pull requests** enabled. The workflow only creates the
version PR; it never approves or merges it.

The Mac signing secrets, exactly these names (the Mac job signs, notarizes and staples only when
`MAC_CERT_P12_BASE64` is set; without it the build is ad-hoc signed):

| Secret | Value |
|---|---|
| `MAC_CERT_P12_BASE64` | base64 of `~/.config/tako/apple/developer-id.p12` |
| `MAC_CERT_PASSWORD` | `APPLE_DEVELOPER_ID_P12_PASSWORD` from `~/.config/tako/tako.env` |
| `APPLE_API_KEY_P8_BASE64` | base64 of the App Store Connect API key (`AuthKey_<KEYID>.p8`) |
| `APPLE_API_KEY_ID` | the key's Key ID |
| `APPLE_API_ISSUER_ID` | the Issuer ID for a Team key; leave unset for an Individual key |

### 1. `MAC_CERT_P12_BASE64` + `MAC_CERT_PASSWORD`

The Developer ID Application certificate (team `S85QBF7KWC`). Its private key never left this Mac: it is
`~/.config/tako/apple/developer-id.key`, the certificate Apple issued for its CSR is `developer_id.cer` beside it,
and `developer-id.p12` joins them, with its password saved as `APPLE_DEVELOPER_ID_P12_PASSWORD` in `tako.env`. To hand
it to Actions without printing either:

```sh
base64 -i ~/.config/tako/apple/developer-id.p12 | gh secret set MAC_CERT_P12_BASE64 -R hoangvu12/tako
sed -n 's/^APPLE_DEVELOPER_ID_P12_PASSWORD=//p' ~/.config/tako/tako.env | gh secret set MAC_CERT_PASSWORD -R hoangvu12/tako
```

### 2. `APPLE_API_KEY_P8_BASE64` + `APPLE_API_KEY_ID` + `APPLE_API_ISSUER_ID`

An App Store Connect API key for notarization (better than an app-specific
password for CI: revocable, scoped, no 2FA dance):

1. [App Store Connect → Users and Access → Integrations → App Store Connect API](https://appstoreconnect.apple.com/access/integrations/api)
2. Generate a **Team Key** (Developer role is enough for notarizing; App Manager also covers TestFlight uploads), or an
   Individual Key under your own user
3. Download the `.p8` (one chance only) into `~/.config/tako/apple/`, `chmod 600` it, and fill in `APPLE_API_KEY_ID`,
   `APPLE_API_ISSUER` (Team keys only) and `APPLE_API_KEY_PATH` in `tako.env`

```sh
source_env() { sed -n "s/^$1=//p" ~/.config/tako/tako.env; }
base64 -i "$(source_env APPLE_API_KEY_PATH)" | gh secret set APPLE_API_KEY_P8_BASE64 -R hoangvu12/tako
source_env APPLE_API_KEY_ID | gh secret set APPLE_API_KEY_ID -R hoangvu12/tako
source_env APPLE_API_ISSUER | gh secret set APPLE_API_ISSUER_ID -R hoangvu12/tako   # Team keys only
```

### 3. `TAKO_RELEASE_SIGNING_KEY`

The Ed25519 release key (`kid:<pkcs8 base64url>`) whose public half is pinned in
`apps/server/release-signing.ts` and `apps/server/update-check.ts` (a test keeps them equal). The assemble job
signs `latest.json` with it; without it the release still builds but apps never hear about it. A new key:
`node scripts/release-keygen.mjs rel-2027-01 ~/.config/tako/keys`, pin the printed public key in both
files, ship an app with it, and only then switch the secret.

### Entitlements

`build/entitlements.mac.plist` covers the app and, through `entitlementsInherit`, every nested executable
(Electron helpers, the speech helper, the headless browser, native modules):

| Entitlement | Why |
|---|---|
| `cs.allow-jit` | V8 in the app, its helpers and the headless browser |
| `cs.disable-library-validation` | the server (the app run as Node) loads native modules; bots may load ones they install |
| `device.audio-input` | dictation (the speech helper and the composer) |
| `automation.apple-events` | `osascript`: opening Terminal, reading the screen size, bots driving apps the person allows |

`cs.allow-unsigned-executable-memory` is deliberately absent: the app run as Node with only these entitlements and the
hardened runtime ran optimized JIT code and WebAssembly on arm64 and x64 (2026-11-14). Add it back only with a
crash that proves the need. No camera, location, contacts or calendar access is used on the Mac (`apps/desktop/app-permissions.mjs` keeps camera off).
The matching purpose strings are in `mac.extendInfo` in `build/electron-builder.yml`.
