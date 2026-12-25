# Store launch: Tako for Android

What it takes to put the phone app (`apps/mobile`, Capacitor 8) on Google Play, what is already done, and the steps only
the owner can take. Written 2026-11-14.

Related: `docs/mobile-readiness.md` (the app's architecture), `docs/phone-push.md` (push keys).

## Owner-only steps (need your login)

Google (play.google.com/console). State on 2026-11-25:

- Developer account **Tako** (personal), ID `4895116571946777115`, under siddz.dev@gmail.com. Identity verified
  2026-11-10. **Blocked:** "Verify your phone numbers" is still open, and Play disables Create app until it is done.
- Signed bundle built earlier: versionName 1.2.10, versionCode 11, from dev with `TAKO_ANDROID_VERSION_CODE=11
  TAKO_ANDROID_VERSION_NAME=1.2.10 apps/mobile/scripts/build-android-release.sh`. Not uploaded yet: there is no app
  record to upload to. The sideloaded APK has moved past it (every release carries the newest one; `android` in
  https://dusk.bot/releases/latest.json names its version, 1.2.12 code 13 as of 0.2.31), so rebuild the bundle with a
  versionCode above the APK's before the first Play upload.
- Push uses the "Messages" notification channel (id `messages`, high importance): made at app start, the manifest's
  FCM default, and named in every FCM message.

Left for you on Google: Play Console, Home, Verify your phone numbers, View details, Go to account details. Check the
contact phone and the developer (public) phone, press Verify on each, take the code by SMS or call, enter it. After
that the steps below can run (an agent can do them through the browser once Create app is enabled).

1. Create the app: name **Tako**, default language English (United States), App, Free.
2. Start **closed testing now**: personal accounts made after 13 Nov 2023 need 12 testers opted in for 14 days in a row
   before production access unlocks (section "Android, closed testing").
3. Testing, Closed testing, create track, upload `app-release.aab` from `apps/mobile/scripts/build-android-release.sh`,
   accept Play App Signing (Google holds the app signing key; ours is only the upload key).
4. App content: privacy policy, app access (demo account), ads (none), content rating, target audience (18+), data
   safety, news app (no), government app (no), financial features (none), health (none).
5. Store listing: text and graphics below, from `docs/store/play`.
6. When eligible: Apply for production, then roll out.

## Status at a glance

| Item | State |
|---|---|
| Android signed `.aab` | **verified** here: 1.2.10 (11) built and signed with the upload key, target SDK 36; Play upload waits for phone verification |
| Upload keystore | made, outside the repo (below) |
| Screenshots | made (`docs/store/play`) |

## Mac App Store: not viable for the desktop app

Every Mac App Store app must run in the App Sandbox. The desktop app's core features are things the sandbox forbids or
App Review refuses:

| What the desktop app does | Under the sandbox |
|---|---|
| Spawning docker or podman, ssh to the person's servers | Child processes inherit the sandbox; they cannot reach the docker socket, other users' files, or arbitrary binaries outside the container |
| A local HTTP server run as `ELECTRON_RUN_AS_NODE`, a headless Chromium | Both are separate executables that would each need signing into the sandbox, and the server's file access would be confined to the container |
| `osascript` Apple Events to other apps | Needs a temporary-exception entitlement per target app, which App Review rarely grants |
| Downloading and running engines and tools after install | Guideline 2.5.2 (no downloaded code that changes features) |

**Verdict: ship the Mac app outside the store, Developer ID signed and notarized** (being set up separately; see
`docs/releasing.md`). A Mac App Store "lite" build would have to drop local containers, ssh and remote
servers, the tunnel, Apple Events automation and Android control, which leaves a chat client for bots running
elsewhere. That is what the phone app already is, so it is not worth a second Mac build now.

## Android

### Identity and build

| Setting | Value |
|---|---|
| Package name | `io.github.hoangvu12.tako.mobile` |
| versionCode / versionName | `TAKO_ANDROID_VERSION_CODE` (default 1; raise it for every upload) / `TAKO_ANDROID_VERSION_NAME` (default 1.0) |
| minSdk / compileSdk / targetSdk | 24 / 36 / 36. Play requires new apps and updates to target API 36 (Android 16) since 31 Aug 2026; 36 passes. Expect API 37 to be required from Aug 2027 |
| Permissions (merged manifest) | INTERNET, ACCESS_NETWORK_STATE, ACCESS_WIFI_STATE, ACCESS_LOCAL_NETWORK, CAMERA, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, VIBRATE, POST_NOTIFICATIONS, WAKE_LOCK, c2dm RECEIVE (push) |

### Upload key and Play App Signing

The upload key is at `~/.config/tako/android/tako-upload.p12` (PKCS12, RSA 4096, alias `tako-upload`, valid to
2056-11-06; directory mode 700, file mode 600). Its passwords are `ANDROID_UPLOAD_STORE_PASSWORD` and
`ANDROID_UPLOAD_KEY_PASSWORD` in tako.env (the same value: PKCS12 keeps one password). **Back the file and the password
up together** (the encrypted backup you use for tako.env); if the upload key is lost, Play support can reset it, which
takes days.

Upload certificate fingerprints (public, for Play or Firebase forms):

```text
SHA-256: 21:82:1A:2F:54:24:66:66:3A:91:FC:5E:F6:6E:74:81:EE:FA:87:50:F5:CA:0D:D6:C3:B3:5C:62:18:68:D6:34
SHA-1:   F2:C8:FB:2A:A4:AD:BC:91:A6:DD:46:AD:8F:40:48:8F:2F:AD:5D:39
```

With Play App Signing, Google signs what users install with its own app signing key. Firebase and Android App Links
want **that** key's SHA-256, from Play Console, Test and release, App integrity, after the first upload.

`apps/mobile/android/app/build.gradle` reads `ANDROID_UPLOAD_KEYSTORE_PATH`, `ANDROID_UPLOAD_KEY_ALIAS`,
`ANDROID_UPLOAD_STORE_PASSWORD`, `ANDROID_UPLOAD_KEY_PASSWORD` from the environment or `~/.gradle/gradle.properties`.
Without all four the release build is unsigned (Play refuses it). Nothing secret is in the repo.

```sh
apps/mobile/scripts/build-android-release.sh
TAKO_ANDROID_VERSION_CODE=2 TAKO_ANDROID_VERSION_NAME=1.0.1 apps/mobile/scripts/build-android-release.sh
# -> apps/mobile/android/app/build/outputs/bundle/release/app-release.aab, and the signing fingerprint
```

### Closed testing (start now)

Personal developer accounts created after 13 November 2023 must run a closed test with **at least 12 testers opted in
for 14 days in a row** before they can apply for production. The clock starts when the 12th tester opts in, and it
resets if the count drops below 12.

1. Upload the first `.aab` to a closed track (Testing, Closed testing) and send it for review (usually hours to a few
   days).
2. Testers: add a Google Group or an email list of 15 to 20 people (spare ones in case some opt out). Each opens the
   opt-in link, taps "Become a tester", and installs from Play. Ask them to keep it installed and open it a few times;
   Google looks at engagement when you apply.
3. After 14 days with 12 or more: Dashboard, Apply for production, answer the questions about the test.

### Data safety form

Data is encrypted in transit: **Yes**. People can request deletion: **Yes** (in the app, and at a web address Play
requires: https://dusk.bot/delete-account, which works without the app installed).

| Data type | Collected | Shared | Purpose | Optional |
|---|---|---|---|---|
| Personal info: Email address | yes, when signed in | no | App functionality, Account management | yes |
| Personal info: User IDs | yes, when signed in | no | App functionality, Account management | yes |
| Device or other IDs | yes (push token) | no | App functionality | no |
| Messages: Other in-app messages | yes, when the bot runs on our servers | no | App functionality | yes |
| Audio: Voice or sound recordings | yes, during a voice call with a bot on our servers; processed ephemerally | no | App functionality | yes |

Microphone: asked for the first time the person taps the microphone in the composer or starts a call, never at
launch. Dictation runs through the phone's own speech recognizer (offline first, online when the phone lacks the
language pack), and only the words land in the composer. In a voice call the audio streams live either to the computer
running the bot, whose own recognizer hears it in memory, or (a Live call) over WebRTC straight to the voice provider
connected there (OpenAI or Azure OpenAI), with the server only setting the session up and dropping the audio events it
mirrors. Checked in code 2026-11-25: `apps/server/local-voice`, `apps/server/live-call*.ts` and `/api/tts/transcribe` keep audio in
memory only and write none to disk or the database; what was said is saved as chat text. It reaches our servers only
when that computer is a Tako cloud one, hence the Audio row, which can be marked **processed ephemerally**. The voice
provider's own retention (for example OpenAI's API abuse-monitoring logs) is its policy, not ours. A voice service the
person sets up on the phone (their own key) goes straight to that service.

The app reads the pairing code's picture itself, on the phone. Push on Android uses FCM (Firebase project
`tako-514309`, `docs/phone-push.md`): the FCM registration token is the push token above.

### Content rating (IARC questionnaire)

Category: utility, productivity, communication, or other. Answer no to violence, sexuality, language, controlled
substances, gambling. Users interact (chat with AI): yes; shares location: no; unrestricted internet access: yes;
generative AI: yes. Target audience: 18 and over (keeps the Families policy out of scope).

### Listing (Play Console)

| Field | Text |
|---|---|
| App name (30) | Tako (8); fallback "Tako: your ai team" (22). Play does not require unique names |
| Short description (80) | Text the AI bots on your own computer. Approve what matters, from anywhere. (75) |
| Full description | below |
| Category | Productivity |
| Contact email | a real support address (required, shown publicly) |
| Privacy policy | https://dusk.bot/privacy |
| App icon | `docs/store/play/icon-512.png` (512 x 512) |
| Feature graphic | `docs/store/play/feature-graphic.png` (1024 x 500) |
| Phone screenshots | `docs/store/play/phone/*.png` (1080 x 1920, eight) |

Full description:

```text
Tako is your own team of AI bots, and this app puts them in your pocket.

Your bots run on your computer or server, where they do real work: read and answer email, book things, keep an eye on
your site, run your routines. This app is how you stay in touch with them when you are away from your desk.

WHAT YOU CAN DO
- Text any bot like a teammate and read its reply the moment it lands
- Let your bots ask each other for help and split the work
- Say yes or no when a bot asks before it does something that matters
- Get a notification when a bot finishes or needs you
- See your routines and switch them on or off
- Keep writing with no signal: messages wait and send once you are back
- Start a new bot from your phone

HOW IT WORKS
Pair the app once by scanning the code Tako shows on your computer, or sign in to your Tako account. From then on
your phone talks to your bots directly, or through an end-to-end encrypted link when you are away.

PRIVATE BY DESIGN
- No ads, no tracking, no analytics
- Your chats stay with your bots, not on our servers
- Your pairing is kept in the Android Keystore

You choose which AI your bots use, on your computer. Before anything you write goes to an AI provider, the app tells you
who receives it and asks you first.
```

The Play set keeps "plugged into your apps" (shows other companies' app marks) and "on 24/7 with Tako cloud". Play
allows both, but drop the apps shot if a reviewer cites impersonation or trademark.

### Android gaps (decide before production)

- Microphone: done. `RECORD_AUDIO` (with `MODIFY_AUDIO_SETTINGS`, which Capacitor's WebView asks for before it grants a
  call's microphone) is in the manifest. The first dictation asks through `TakoSpeech.requestPermissions()`; if the
  person says no, the composer shows one line: "Allow microphone access for Tako in your phone's settings, then try
  again."
- Cleartext http: allowed in `network_security_config.xml`'s base config (dusk.bot pinned to HTTPS), because Wi-Fi
  pairing dials `http://<the computer's IPv4>:<port>` (`apps/companion/src/endpoints.ts`, kind `lan`) and a `<domain>`
  matches only a name exactly or by suffix, so no private range can be written. The app scopes it instead: on Android
  every fetch goes through `guardCleartext` (`apps/web/src/mobile/cleartext.ts`), which refuses plain http to anything but an IP
  address, a `.local` or `.ts.net` name, or localhost. Play accepts a base cleartext config (a lint and pre-launch report
  note); the guard keeps the app from sending cleartext anywhere public. Pairing through the encrypted link or https is
  unaffected.
- Push: FCM is set up (Messages channel above).

### Screenshots

```sh
node --experimental-strip-types apps/mobile/store/capture.ts /tmp/tako-store/raw
node --experimental-strip-types apps/mobile/store/compose.ts /tmp/tako-store /tmp/tako-store/sheet.png
cp -R /tmp/tako-store/play/* docs/store/play/
```

(`STORE_ONLY='^chat-'` retakes only matching screens.)

## Site URLs

Live on 2026-11-14: https://dusk.bot/support, https://dusk.bot/privacy, https://dusk.bot/terms, and
https://dusk.bot/delete-account (Play's account deletion URL). Marketing URL: https://dusk.bot.
