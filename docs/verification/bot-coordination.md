# Bots working together

A bot writes to another with `message_bot`, straight into that bot's own chat, the
one the person has with it. There is no chat between two bots.

## What a person sees

**In the chat that wrote:** one line, "Messaged Mira", which opens the other bot's
chat. It shows that Mira is at work on it until she wrote back, was stopped, could
not get it, or finished without writing back.

**In the other bot's chat:** the message, with the sender's name, and the work it
starts. A card there (a question, a permission, a sign-in) stands only there. A bot
at work reads the message in the middle of its work; where it can't, the message
waits and the person's own messages go first.

**The answer** comes the same way: the other bot writes back, and that message
stands in the first bot's chat and starts it again. An ordinary reply is for the
person and goes to nobody else.

**News** (`act: false`) wakes nobody and shows in neither chat. The bot reads it the
next time it works.

**No limit:** bots write to each other as often as the work needs. Stop ends it,
however long it went on.

**Stop** also stops what that request asked of other bots, and what those passed on.
It does not stop work the person asked there themselves: that bot is told to leave
the other part.

**Files** named in a message arrive as the other bot's own copies in its folder
`from-bots/`. Code and commits don't travel: the message names the repository and
the branch.

**On another computer** it is the same. When that computer is off, the message
waits and goes out once it is back.

**Work an outside event started** runs in a background chat of the other bot. Only
its result reaches a main chat.

**A thread a bot opened** has no `message_bot`: it reports to its own bot.

## Checks

All of them start servers of their own with a fake AI.

```sh
# one computer, and two linked ones
pnpm exec vp test run --root tests tests/integration/bots-write-to-each-other.integration.test.ts tests/integration/bots-on-two-computers.integration.test.ts
# who may reach whom, and where a message lands
pnpm exec vp test run apps/server/peer-allowlist.e2e.test.ts apps/server/one-chat-rule.e2e.test.ts apps/server/others-words.e2e.test.ts apps/server/teammates-elsewhere.e2e.test.ts
# what the bots are told
pnpm exec vp test run apps/server/drivers/agents-catalog-wire.test.ts apps/server/prompt-surface.e2e.test.ts
```

Whether a real AI writes to others only when it needs them shows only with a real
AI, in a disposable home, never the running app.
