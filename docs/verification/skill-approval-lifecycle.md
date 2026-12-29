# Learned-skill approval lifecycle

```sh
pnpm exec vp test run apps/web/src/state/store.test.ts apps/web/src/components/organisms/chat/ChatView.controls.test.ts apps/web/src/components/organisms/message-cards/ApprovalCard.test.ts apps/server/app-skills/written.test.ts apps/server/independent-task-store.test.ts
pnpm exec vp test run apps/server/index-bot-requests.test.ts -t 'learned skill'
pnpm typecheck
pnpm lint
```

The original failure is a slim bot event arriving before its full replacement
transcript. Previously this changed the thread ID but retained the deleted
thread's messages, including its pending approval. Subsequent snapshots were
ignored because the thread ID now matched, and Deny targeted the wrong thread.

The state tests assert immediate removal of the old transcript, a disabled
composer until its replacement arrives, full-snapshot-first ordering, replay
of intervening events, rejection of old buffered approval patches, and no
rollback from duplicate responses or navigation to another thread.

These tests do not prove provider-specific tool behavior or recover
a bot that the user has already deleted.
