# Phone push

A paired phone gets a push for a notification (a reply, a question, an approval) the person has not already seen. A
message they are looking at, or already read on any device, never pushes.

## How the workspace decides

The workspace (your computer or server) decides, per phone:

- The app tells the workspace when it opens, which conversation is on screen (none on the chat list), and when it goes
  to the background (`PUT /api/mobile/presence` with `away` and `threadId`). It keeps saying it is open every 25 seconds;
  an app that stops for 60 seconds (killed, suspended, out of signal) counts as away. A phone that never reported counts
  as away.
- A notification for the conversation the open app shows is never pushed to that phone.
- Every other push waits 4 seconds first. It is dropped if, by then, the notification was read anywhere (the desktop
  window open on that chat, the phone, "mark all read") or the phone opened that conversation. Several in one
  conversation within those seconds send once, the newest.
- A push the service could not take is tried again after 10 seconds, 60 seconds and 5 minutes, while it is still unread
  and not on screen. A token FCM calls dead is dropped; the app registers again next time it opens.
- An app in the background is not reading the chat it last showed, even where Android keeps its page and stream
  running: a reply there stays unread and pushes, and its notification stays until the person comes back.

## What a push looks like

The bot's name is the title, the line under it is what the bot said (for an ask or a problem, what it is and its
detail), the bot's picture is beside it, and the app icon counts the unread notifications. A conversation's pushes
stack together, one notification per conversation on Android with its lines in it.

- The preview line travels sealed to the phone's own key (`previewKey` in `PUT /api/mobile/push`, X25519, the salt in
  `PUSH_PREVIEW_SEAL`), so only that phone can read it. Without a key (Android
  before 12, an older app) the line is "New message". `GET /api/mobile/device` answers `previewKey: true` or `false`
  (null with no registration), never the key; an app that has a key registers again when the workspace says `false`.
- Android: a phone that registered with `draws: true` gets data-only high priority FCM messages, which Android hands to
  the app even when it is closed; the app draws the notification itself (MessagingStyle, the bot as the person). An
  older app gets the system-drawn notification on the `messages` channel.
- The app keeps each bot's picture (its photo, or its mark) where the notification code reads it while the app is not
  running, and sets the icon's count from its own unread list when it is open.
- A tap opens that conversation, whether the app was open, in the background or not running.

On Android, a conversation read anywhere (the desktop, another phone, "mark all read") also clears its notification on
every other Android phone that was shown it, with the app closed too: once every line a phone got there is read, the
workspace sends that phone a data-only `read` push (normal priority, as it shows nothing) naming the newest line, and the
app takes the notification away unless a newer line arrived since. An older app's system-drawn notifications carry the
conversation as their tag, so a conversation still shows as one notification there.

The desktop app posts its own system banners from the main process (`apps/desktop/desktop-notifications.mjs`), except while
its window has focus; the dock, island and unread dots carry the rest.

The code is in `apps/server/mobile/presence.ts` (where each phone is), `apps/server/mobile/link.ts` (the grace and wiring) and
`apps/server/mobile/push.ts` (sending).

## Checking it end to end

`tako push` lists the paired phones and whether each gave the server a push token; `tako push test` sends each
one a test notification right away (`POST /api/mobile/push/test`, no grace or retries) and prints what FCM
answered: sent, not registered, a dead token (dropped), not deliverable, or failed. The phone app has the same
check in Settings (**Send a test notification**), for that phone alone. A phone that only signed in with a code, not
paired, is not a paired phone and gets no pushes; the app says so in Settings and offers **Pair this phone**
(`POST /api/mobile/device`, its own native session only, never a browser's cookie).

## Where pushes leave from

FCM accepts pushes only from whoever holds the app's keys, so a workspace sends them with its own key:
`TAKO_FCM_SERVICE_ACCOUNT_FILE` (below). Each request gets 6 seconds. A workspace with
no key sends nothing, and its phones get notifications only while the app is open.

## Setup you have to do

Keys and Firebase files are secrets or tied to your developer accounts, so none of this is in the repo, and the keys
work only with an app signed by the same accounts.

### Android (FCM)

1. In the Firebase console, create a project (or use one), add an Android app with package `io.github.hoangvu12.tako.mobile`,
   and download `google-services.json` into `apps/mobile/android/app/` (git-ignored by `apps/mobile/.gitignore`; the
   build applies the Google services plugin only when the file exists). Rebuild the app.
2. Make a service account with only the Firebase Cloud Messaging API Admin role and create a JSON key for it (or, in
   Project settings, Service accounts, generate a new private key). That JSON file is a secret.
3. On the workspace, set `TAKO_FCM_SERVICE_ACCOUNT_FILE` to that file's path (`chmod 600`) and restart.

### Check it

1. Pair the phone, allow notifications when asked, and open Settings, Notifications in the app once.
2. Put the app in the background, then make a bot answer you (or ask you something) from the desktop.
3. The phone should get the bot's name with what it said within a few seconds; tapping it opens that conversation.

If nothing arrives, `tako push` shows which push keys the server has and `tako push test` what FCM
answered.
