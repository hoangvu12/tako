# Phone app readiness

Notes from the `feat/mobile-ready` pass (2026-11-11): what the phone app is, how it stays in step with the desktop app
and the account service, every bug found and fixed. Status words used below: **pass** (was already right, checked), **fixed** (wrong, changed on this branch),
**needs owner** (needs an account, a key, a decision or another branch), **unverified** (could not be checked here).

## 1. Architecture

The phone app is the React app's phone layer (`apps/web/src/mobile/`) inside a Capacitor shell (`apps/mobile/`). The web bundle
is built into the app; the app never loads its interface from a server.

```text
 phone app (web view, bundled UI)
   AccountGate ........ the hosted account (dusk.bot), optional by build flag
   ConnectionGate ..... picks the saved workspace, installs its transport, or shows pairing / unreachable
   MobileApp .......... the shared store (same reducer as the desktop) under the phone's own screens
        |
        |  one of these transports, all behind the page's own fetch and EventSource
        v
   https .............. the workspace's public address (your server, a hosted address, a Tako cloud computer)
   companion .......... the Mac's sidecar on the same Wi-Fi or tailnet (http, port 8810, allowlisted routes)
```

### What each side keeps

| Where | What | Notes |
|---|---|---|
| Phone, preferences | Saved workspaces (label, routes, device id), which one is active, the outbox per workspace, the push registration it last sent, haptics, intro seen | Not secret |
| Phone, Keystore | The session token per workspace, the account grant | `@aparajita/capacitor-secure-storage` |
| Workspace (your computer or server) | Bots, chats, files, routines, approvals; the list of paired phones with each one's session and push token; who is away | The only copy of the content |
| Account service | The account, its sessions (one per signed-in phone), enrolled workspaces | Deployed by the owner; not live today |

### How the three stay in step

- **One store, one stream.** The phone runs the same store as the desktop. It reads a snapshot (`GET /api/bots`) and
  then follows the workspace's event stream (`/api/events`) from the snapshot's cursor. A stream that cannot resume says
  so and the store reads a fresh snapshot. Everything a person sees on either client is a frame from the same stream.
- **Sends are idempotent.** Each message carries a `sendId`; the workspace stores a `sendId` once. The phone's outbox
  keeps what has not been answered and sends it again with the same id.
- **Read state lives on the workspace.** A client marks a chat read when the chat is in front of the person
  (`apps/web/src/lib/chat-in-front.ts`).
- **Removal lives on the workspace.** Removing a phone revokes its session.
- **Push is decided by the workspace** from the phone's presence beats (docs/phone-push.md).
- **The account** is checked at launch and each time the app returns to the front.

## 2. Sync: what was checked, what was wrong, what is still open

Two runs drive real clients:

- `node --experimental-strip-types scripts/mobile-two-client-e2e.ts` (new): the desktop renderer and the phone app, each
  in its own headless Chrome, on one isolated fixture. **33/33 checks pass.**
- `node --experimental-strip-types scripts/mobile-sync-e2e.ts` (existing): a stand-in phone through the relay and
  through the companion sidecar, including removal. **34/34 checks pass.**

| Area | Status | Evidence |
|---|---|---|
| Phone to desktop, desktop to phone, bot reply on both | pass | two-client run: "it shows on the desktop", "it shows on the phone", replies on both, each stored once |
| Read and unread, list order and preview | **fixed** | bug 4 below; two-client run fails on exactly the two unread checks without the fix |
| Bots renamed or deleted on one side | pass | two-client run (rename and delete reach both). Create from the phone: unit tested only |
| Outbox while offline | pass | two-client run: written offline, not on the server, then on the server and the desktop exactly once. Unit tests in `apps/web/src/mobile/outbox.test.ts` cover retries and the give-up |
| Back from the background | pass (browser) | two-client run freezes the phone page, sends meanwhile, wakes it. **Unverified on a device** |
| Network change, sleeping Mac, workspace restart over the relay | **fixed** | bug 2 below (unit tests). Not driven end to end |
| Phone removed from the desktop | **fixed** | bug 3 below (unit tests, plus the existing run proves the server side) |
| Signing out or deleting the account elsewhere | **fixed** | bug 8 below (unit tests) |
| Pairing a second phone | pass | each pairing is its own device and session on the workspace (`apps/server/mobile/link.ts`); not driven with two phones |
| Push for the right bot, opening the right chat | **unverified** | the tap target is parsed and opened (`MobileApp.tsx`, `notificationTarget`); needs push keys and a device |
| Permission asks answered once | **unverified here** | the phone renders the shared approval card and the workspace refuses a second answer (server tests). Not driven with two clients: the fake engine's approval recipe was not wired into the run |
| Attachments and file cards across two clients | **unverified here** | file upload and download are in the existing run. Not driven with two clients |
| Routines switched on or off | **unverified here** | the routines sheet reads the same store; not driven |
| A Tako cloud computer that is asleep | **fixed** (wording), **unverified** | the store stops reconnecting to a sleeping Cloud by design, and the phone's home said "Reconnecting" though it was not trying. It now says "Asleep · wakes when you type", then "Waking up", from the same power state the desktop reads (`apps/web/src/lib/cloud-power.ts`). Not checked against a real Cloud computer |

### Bugs found and fixed

1. **The phone bundle did not build.** `src/mobile/account/account-client.ts` imports the sign-in helpers from
   `electron/cloud-signin.mjs`, which gained a `node:crypto` import on 2026-11-10. `pnpm mobile:build` failed, so no
   store build was possible. The node-only function moved to `electron/cloud-signin-link.mjs`. CI only typechecked the
   phone app; it now builds it too.
2. **A phone on the relay never reconnected.** Any failed poll or post closed the relay channel for good
   (`apps/web/src/mobile/transport/relay.ts`), so backgrounding the app, a change of network or a relay restart left it on
   "Reconnecting" until it was force-quit. A link (epoch, sequence, poll loop) now ends alone and the next request starts
   another, which the relay already reads as the writer restarting. Three new tests in `relay.test.ts`.
3. **A phone removed on the computer did not notice until its next cold start.** Only the desktop shell listened for the
   ended session. The connection gate now hears it (a refused request, or a refused event stream), checks the session
   once, and leaves for pairing with "This phone was unlinked". Over the relay, removal deletes the phone's channel, so
   a relay answer of "no such channel" now means removed, not offline (`RelayGoneError`). Tests in
   `ConnectionGate.test.ts`, `pair.test.ts`, `transport.test.ts`, `relay.test.ts`.
4. **The last chat opened was always marked read.** Leaving a chat on the phone left it selected in the store, which
   marks every reply to the selected chat read while the app has focus. The chat never showed unread on the phone, lost
   its unread dot on the desktop too, and its notification was dropped. One predicate now decides whether the selected
   chat is in front of the person; the phone's list covers it. Found by the two-client run.
5. **Template art.** The app icon and launch image were Capacitor's own. They are now drawn from the brand vector by
   `apps/mobile/scripts/make-icons.mjs`.
6. **Dead end and plan link in Settings.** "All settings" closed the sheet and opened nothing (the phone never draws
   the desktop's settings window). It is gone. "Account dashboard" opened the page that sells plans; it no longer shows
   in the Android app. A shared card that asks for the computer app's settings ("Connect your subscription" on a
   failed reply) now opens a short note saying where that lives.
7. **Sign-in buttons that led nowhere.** The phone showed Google, Apple and X whether or not the service had them
    switched on. It now asks the service and shows none when it cannot ask.
8. **An account signed out or deleted elsewhere stayed signed in** until the app was relaunched. The account is checked
    again each time the app comes back; a refused token returns to sign-in, a network failure keeps the account.
9. **The status bar did not follow the look.** Changing Appearance, or the system changing it, left the clock and
    battery in the old colour. It follows now.
10. **Pairing ids without the fallback** (`crypto.randomUUID()` on a page that is not a secure context); the repo's own
    guard test was red on this. Uses the shared helper.
11. **Android:** cloud backup of app data was on (the saved workspace list would travel to a new phone without its
    keys); no portrait lock; template icons. Fixed in the manifest and resources; the debug build succeeds. Not run on a device or emulator.
12. **Development leftovers in a build:** the phone preview page was built into the bundle, and the installed app read
    the preview's URL switches. The page is no longer an entry of the build; the installed app ignores the switches.

### Observed, not changed

- The desktop renderer keeps two visible text boxes on a fresh fixture ("Describe any job..." beside the composer) and a
  full-screen welcome layer until the welcome flow is done. Test drivers must mark the welcome done and aim at the
  composer by its placeholder. Not a phone matter.
- Message action buttons in a chat row (reply, copy, more, react) measure 36 x 36 css px in the phone layout
  (`apps/web/src/components/`, shared with the desktop). WCAG 2.5.5 asks for 44. Fix: give them `min-width: 44px;
  min-height: 44px` inside `.tako-mobile [data-mobile-chat]`, as `mobile.css` already does for the composer's buttons.
  Left alone because it changes the shared transcript's row layout.

## 3. Quality pass

| Item | Status | Evidence |
|---|---|---|
| Safe areas, home indicator | pass | `viewport-fit=cover`; every bar and sheet pads with `env(safe-area-inset-*)` (`mobile.css`) |
| Keyboard in chat | **unverified** | native will/did events drive the transcript and composer (`keyboard.ts`); needs a device |
| Swipe back, pull to refresh, sheet drag | pass (code), **unverified** (feel) | springs carry release velocity (`NavStack.tsx`, `Sheet.tsx`, `gesture.ts`) |
| Long threads at 60fps | **unverified** | the page mounts offscreen and slides once it has painted (`NavStack.tsx`); needs a device and a long thread |
| Haptics | pass | one tap as a message leaves, one as a reply lands, a tick on switches, an error buzz; collapsed within 40 ms; a Settings switch turns them off |
| Dark and light | **fixed** (status bar) | seen in headless Chrome |
| Screen reader names | pass | a sweep of intro, pairing, code entry, sign-in, home, create and search found no control without a name and no image without alt text |
| Touch targets | **fixed** (one of mine) and one finding | the demo pill was 32 tall, now 44. Message action buttons: see "Observed" |
| Reduced motion | pass | `MotionConfig reducedMotion="user"`, CSS branches, the nav stack cross-fades instead of sliding |
| Empty and error states | pass | empty home, skeleton, unreachable screen with retry and countdown, pairing errors by cause |
| First run | pass (browser) | intro, pairing by camera or 12 character code or pasted link, sign in to Tako cloud |
| Dead ends, placeholder text, debug UI | **fixed** | bugs 6, 7 and 12 |

## 4. Legal: copied material

The audit (`GROK-COPY-AUDIT.md`) found xAI's typefaces, Anysphere's icon font, six sounds, the mascot engine, captured
mascot bodies, file glyphs and app logos in the app, all of them in the phone bundle. I did not replace any of them
(branch `chore/own-assets` and the mascot work do); the phone layer uses the avatar and icon components only through
their public interfaces, and refers to the default skins through `THEME_SKINS`, so those swaps land underneath.

**The release gate.** `apps/mobile/scripts/release-gate.mjs` inspects a built bundle and fails on:

- any file whose content matches a flagged file (61 SHA-1 hashes in `flagged-assets.txt`: the three fonts, six sounds,
  51 logo PNGs and `1password.svg`), whatever it is renamed to;
- the flagged font families (`XVF`, `X VF`, `X Mono VF`, `Grok Icons`, `Cursor Icons`) named in CSS or script, and their
  file names;
- literals that survive minifying from the copied engine (`mascot-motion-engine.js`), the captured bodies
  (`shared/grok-bodies.ts`) and the file-kind glyphs (`file-kind-glyphs.ts`);
- development leftovers: the preview page, source maps, a live-reload address in `capacitor.config.json`.

It also reads `scripts/testing/third-party-asset-hashes.txt` once `chore/own-assets` has merged, so the two guards share
one list. Both Android build scripts run it. `pnpm mobile:gate` runs it by hand and `pnpm mobile:release` builds, gates and syncs.

Evidence: `scripts/testing/mobile-release-gate.test.ts` covers each rule.

**What must merge before a store build is allowed** (the gate turns green only when all of it has):

1. `chore/own-assets`: the two xAI typefaces, the icon font and its glyph map, the six sounds, the file-kind glyphs, the
   app logos.
2. The mascot engine and bodies (the audit's package B): `apps/web/src/components/mascot-motion-engine.js` and
   `shared/grok-bodies.ts` replaced by our own engine and shapes.
3. Then run `node apps/mobile/scripts/release-gate.mjs --record` only if new flagged files were found; it never drops a
   hash it already knows.

Not enforced by the gate, and still the owner's call before a public release (the audit's medium findings): the default
skins named and measured from Grok (`grok`, `grok-dark`), the per-hue palette tables, the onboarding strings that match
Grok's, and the Grok Bot logo in the import dialog. The skin ids are visible in the bundle as plain strings.

## 5. Android, quick check

| Item | Status |
|---|---|
| Target SDK 36, minimum 24 | pass for Play's current target requirement |
| Permissions | INTERNET, CAMERA, VIBRATE, POST_NOTIFICATIONS. **Gap:** no RECORD_AUDIO, so dictation, voice notes and calls cannot work in the Android app; add it (with MODIFY_AUDIO_SETTINGS) or hide those controls |
| Cleartext | **Gap:** http to a Mac on the same Wi-Fi is blocked on Android 9 and later; needs a network security config that allows local addresses |
| Backup | **fixed**: `allowBackup="false"` |
| Orientation | **fixed**: portrait |
| Icons and launch images | **fixed**: our own |
| Payments policy | pass: no purchase link |
| Account deletion | **needs owner**: Play also wants a web address where an account can be deleted without the app; the account page serves |
| Push | **needs owner**: `google-services.json` and an FCM service account (docs/phone-push.md) |
| Release signing | **needs owner**: no signing config |
| Legal pages | **needs owner**: publish a privacy policy and terms; the old drafts are deleted |
| Build | pass: `./gradlew assembleDebug` succeeds with these changes (debug APK only; nothing was installed or run) |

## 6. What was proven, and how

| Check | Command | Result |
|---|---|---|
| Phone bundle builds | `pnpm mobile:build` | pass |
| Typecheck | `pnpm typecheck`, `pnpm --filter @tako/mobile typecheck` | pass |
| Lint | `pnpm lint` | 0 warnings in files this branch touched; the command still exits 1 on 6 warnings that are on `main` in files this branch did not touch (`apps/web/src/components/organisms/chat/chat-bubble.ts`, `apps/server/first-message-job.ts`) |
| Tests for everything this branch changed | `pnpm exec vp test run apps/web/src/mobile packages/shared/mobile-link.test.ts apps/web/src/lib/chat-in-front.test.ts apps/web/src/lib/random-uuid.test.ts scripts/testing/mobile-release-gate.test.ts scripts/ci-workflow.test.ts apps/web/src/components/account-gate` | 22 files, 295 tests, all pass |
| Renderer, shared, Electron, companion and link service tests | `pnpm exec vp test run src shared electron apps/companion apps/link-service` | 937 of 952 files pass (9676 tests pass, 24 fail). The same 24 tests in the same 15 files fail on the base commit `b40320d40` (run there from an export of it), so none is new; the `random-uuid` guard that was red on the base is green here |
| Electron node tests | `pnpm test:electron`, `pnpm check:electron` | 1662 tests, 0 fail; 396 modules syntax-checked |
| Whole `pnpm test` | `pnpm exec vp test run && pnpm broker:test && pnpm test:electron && pnpm test:packaged-server` | **not completed.** The full vitest run (2398 files, with the slow `apps/server/*.e2e` files) was stopped after about an hour on a busy machine. This branch changes nothing under `apps/server/`. Of the server files that did run: `apps/server/drivers/agents-proxy.test.ts` fails 3 of 160 (also on the base), `apps/server/index.test.ts` fails 3 of 307 when run alone (165 under load). `broker:test` and `test:packaged-server` were not run |
| Android debug build | `cd apps/mobile/android && ./gradlew assembleDebug` | BUILD SUCCESSFUL |
| Two real clients | `node --experimental-strip-types scripts/mobile-two-client-e2e.ts` | 33/33 |
| Relay and companion routes | `node --experimental-strip-types scripts/mobile-sync-e2e.ts` | 34/34 |
| Screens at phone size | headless Chrome, 390 x 844 and the store sizes | home, chat, create, search, notifications, settings, sign-in, pairing; light, dark, 135 percent text |
