# Cards a bot shows in the chat

A bot shows a card with `show_ui` (A2UI). The person picks, fills in or ticks,
and what they send reaches the bot as their next message.

To see cards with a real bot, paste the prompts in
[Cards in the chat: prompts to try with a real bot](ui-card-prompts.md).

## Server

Run the launcher-managed fake-engine fixture:

```sh
pnpm exec vp test run apps/server/ui-cards.e2e.test.ts
```

The test starts a disposable server and obtains a real turn capability from
its fake engine. With it, it shows cards on the internal card route, changes,
finishes and deletes them, and is refused for a card that is not valid. It taps
through `POST /api/bots/ID/messages` with a `uiAction` and checks what the
engine is given, that the person's message replies to the card, that a retry
with the same `sendId` does not send twice, and that a tap on an older version
is refused.

## Renderer

```sh
pnpm exec vp test run apps/web/src/components/organisms/widgets
TAKO_UI_E2E=1 pnpm exec vp test run scripts/testing/chat-gallery.e2e.test.ts
```

Cards in every state (open, picked, answered in own words, turned down, done)
are drawn side by side by the chat gallery (`scripts/testing/chat-gallery`,
scenarios `ui-cards`, `ui-card-questions` and `old-cards`).

Expected: picking an option of a card with one question sends it at once and
folds the card to one line. A form keeps what was entered after a reload, folds
to a tick and the button's words when it is sent, and `Details` shows what was
sent, read-only. A card from before `show_ui` shows as its words.
