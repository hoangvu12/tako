# Tako, everyone's helper

Tako is the bot every place gets once: a new
install's first bot and its Chief of Staff, or, for an install that already has
bots, a helper beside them. It can be deleted or archived like any other bot
once it is not the Chief of Staff and another bot remains, and is not made
again after that; while it is the Chief or the only bot, the refusal says
which. The person takes it off the sidebar with "Show Tako in the sidebar" on
its **Name and role** page, which its menu's **Hide from sidebar** also turns off.

## Automated checks

```sh
pnpm exec vp test run apps/server/default-bot.test.ts apps/server/default-bot.e2e.test.ts \
  apps/server/team-setup-requests.test.ts apps/web/src/lib/default-bot.test.ts \
  apps/web/src/lib/tako-landing.test.ts
```

- `apps/server/default-bot.test.ts`: a fresh install gets one Tako once; an
  existing install gets one once on update and its Chief is untouched; a new
  install's renamed Tako is adopted, not duplicated; the intro shows once,
  not after it was answered or dismissed; delete and archive are refused
  while it is the Chief or the only bot and allowed after; a
  move to My Cloud and coming home leave exactly one.
- `apps/server/default-bot.e2e.test.ts`: on a real fixture server, `DELETE
  /api/bots/:id` answers 409 while it is the Chief, the switch hides and
  shows it, a Tako that is not the Chief creates a bot with `create_bot`, and
  once another bot is the Chief it deletes (200).
- `apps/server/tako-notifications.test.ts`, `apps/server/drivers/agents-tako-tools.test.ts`
  and the second case of `apps/server/default-bot.e2e.test.ts`: Tako alone gets
  `list_unread_notifications` and `mark_notifications_read`, listed last.
  The list returns the unread feed (bounded, trimmed) with a lean per item;
  marking read takes only finished work (`done`, `delegation-settled`), leaves
  questions, approvals, failures, deferred runs (`routine-deferred`, which the
  app routes as an ask), sign-ins, money, mentions and unrecognised kinds
  unread, has no mark-all, and says what it marked and what it left. A `done`
  item is the bot's final reply and may end in a question: the list's text says
  such an item is the person's, to be marked read only if they said so.
  Personal installs only (refused on any team server); no other bot may call
  them. The list is annotated read-only like the other reviewed reads.
  `apps/server/drivers/agents-catalog-wire.test.ts` budgets the `+tako` profiles,
  each within 2% of the same Chief's list without them.
- `apps/server/team-setup-requests.test.ts` ("Tako's Chief-level team setup"):
  it adds specialists like a Chief but never changes who the Chief is.
- `apps/web/src/lib/default-bot.test.ts`: a renamed Tako is found by its mark,
  visibility follows the saved switch, and the viewer gets their own helper.
  Current first-run UI is covered by `apps/web/src/components/onboarding/WelcomeFlow.test.ts`,
  not the removed Meet Tako popup.
- `apps/web/src/lib/tako-landing.test.ts`: the rows already in the sidebar glide down
  by the new row's height, the avatar lands in the new slot and leaves nothing
  behind, reduced motion only fades the row in, and a hidden sidebar just adds it.
- `apps/server/default-bot.test.ts` also: a place with no Chief gets Tako as its
  Chief; a place with a Chief keeps it. Either way the daily brief comes from
  Tako, hidden from the sidebar or not, and its intro says so. How the watch
  moves to Tako is in [Proactive routines and the brief](proactive-routines.md).

## By hand

Launch the app against an isolated fixture (`docs/verification/README.md`),
finish the first-run welcome, then:

1. Follow the current [welcome flow](onboarding.md) in a fresh fixture.
   It should finish in Tako's chat; the retired Meet Tako popup is absent.
2. Tako's first message says what it does in the app's language, with
   example asks and, on a new install, only the setup steps still to do. Each
   step opens the app's own flow.
3. Its sidebar menu offers **Hide from sidebar** and **Delete**; Delete is
   refused with the reason while it is the Chief or the only bot, and the
   switch in Settings → Models brings a hidden one back.

