# The record of a turn

Every turn that starts in a bot's chat, whatever started it (a person, a routine, an outside event, another bot's message, a goal run), has one record while it is open. The record knows whether the turn runs, waits for the person or has ended, and what happens to it after a restart. `apps/server/runtime/` keeps it, `apps/server/coordinator.ts` is the only door to it, and `apps/server/runtime/*.test.ts` proves it on fake engines.

What one bot writes to another is not a record here: it is an ordinary message in the other bot's chat, which starts an ordinary turn there. [Bots working together](verification/bot-coordination.md) describes that.

## Storage

SQLite in `DATA_DIR/runtime.db`: one row per record and an append-only trail of every change. A change writes the row and its event in one transaction before anything acts on it, so a crash loses nothing that was acknowledged.

## Lifecycle

```
running ──turn ends──> completed | failed | cancelled
   └──question or card for the person──> needs_input ──answer──> running
```

- **A turn ends once.** The ending is written once and never changed.
- **Cards and questions park it.** A turn that leaves the person something to act on (a sign-in, a credential, a team setup, a question) ends `needs_input`. What the person does on the card runs the next turn of the same record. Waiting on a card never expires.
- **A turn that stops short goes on.** At a step cap, or where a computer could not be had, the same record is queued again and its next turn opens with why. Two continuations in a row without a successful tool call, or the same error three times, end it as failed.
- **Stop** ends it as cancelled and marks its open cards as stopped.
- **A goal run's steps** end plainly and are never run a second time.

## After a restart

| State at shutdown | What happens |
|---|---|
| `queued` | Starts normally. |
| `running`, nothing known to have gone out | Runs again once, told to check what it did already. Cut a second time, it fails and says so. |
| `running`, it had sent, posted, pushed or paid | Does not run again: it fails and says what it had done, so nothing is done twice. |
| `needs_input` | Stays parked. A card already in place is not posted again. |

## Level

A record's level is the mode its turn runs in: the one the person picked on Settings › Permissions, or `read-only` for a bot set to Read-only. A turn another bot's message started never runs above the level that message carries.

## Engines

Drivers declare what they can do in `apps/server/runtime/capabilities.ts` (`resume`, `stepCap`, `subagents`). The rules read these flags, never a driver's name.

## The tools a turn is listed

Every turn of one conversation is listed the same tools, byte for byte, so the provider's cached prompt carries over. What a turn may not do it is told when it calls the tool. Only what is fixed for the conversation shapes the list: a chat of the bot's own has `message_bot`, a thread a bot opened doesn't.
