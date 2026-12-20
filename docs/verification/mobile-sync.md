# Phone sync: launch, two clients and notifications

## Launch to first content, and a reply heard live

iPhone 1.2's connection code and this tree's, each timed from launch to the chat list against routes that never answer
(a secure access address, a tailnet name) ahead of the computer's Wi-Fi address; then the live stream asked the way the
iPhone's web view asks it (a preflight and a read with `Origin: capacitor://localhost`) of desktop 0.2.20's companion
and of this tree's, with a message sent and its reply waited for on that stream.

```sh
node --experimental-strip-types scripts/phone-cold-start.ts
```

Node's fetch gives up connecting after 10 s, so a route that never answers costs iPhone 1.2 10 to 15 s here where the
device waits its full 15 s.

## Two real clients

The desktop renderer and the phone app, each in its own headless Chrome, on one isolated fixture: a message sent from
either shows on the other with the bot's reply, each stored once; a reply nobody is looking at stays unread and the
phone's list says so, and opening it on the phone reads it for both; a rename and a delete reach both; a message written
with no connection waits in the phone's outbox and is sent exactly once when the connection returns; a phone back from
the background shows what it missed.

```sh
node --experimental-strip-types scripts/mobile-two-client-e2e.ts
```

It starts its own fixture and two dev servers on free ports. The phone page reaches the fixture as a same-origin client,
so the bearer and companion routes stay with `apps/companion/test/mobile.test.ts` and the tests beside
`apps/web/src/mobile/transport`. Permission asks, group chats, attachments, a workspace restart and push are not driven here.

## A notification seen on one device

A phone paired and registered for iPhone push against a push relay stub, a desktop that reports where the person is
(`PUT /api/mobile/desktop`) and real turns whose "done" is the notification: with nobody at a desktop the phone is pushed
after the grace; shown on a desktop where the person is, the phone stays quiet until they leave it, and gets it then only
if still unread; a read sends the iPhone a read for that conversation; the notify frame says `phone: "open"` or
`"viewing"` while the phone app is open.

```sh
node --experimental-strip-types scripts/notification-seen-once-e2e.ts
```

A harness restart between the push and the read, the desktop's banners and the phone apps themselves are covered by
`apps/server/mobile/link.test.ts`, `apps/desktop/desktop-notifications.node-test.mjs` and `apps/web/src/lib/notify.test.ts`, not here.
