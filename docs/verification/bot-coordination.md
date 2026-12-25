# Bots working together

Two bots have one conversation together, and everything they ask each other goes
there. Each request is a job. `docs/runtime-contract.md` has the rules underneath.

## What a person sees

**In the chat that asked:** one line per job, which changes in place.

| Line | When |
|---|---|
| Messaged Mira | The job is queued or runs |
| Waiting for Mira to come online | Mira's computer is off |
| Mira needs your answer, Mira needs your OK | A question or a permission waits on the person; the line opens the card |
| Mira replied | Done; the arrow has the answer |
| Mira couldn't finish, Mira couldn't share the answer | It failed, or the two may no longer reach each other; the arrow has the reason |
| You stopped Mira, Stopped Mira | The person stopped it, or a bot did |

The asking bot answers by itself once the result is there. Its chat stays usable
meanwhile: a message to it runs straight away, and the job goes on.

**In the conversation between the two:** every request, change, question and
answer, each with its job. The person can read it and answer the cards in it, not
write in it. It sends no notification of its own except for a card, and is never
marked unread. Work an outside event started has a second conversation of the
same pair.

**A change** goes to the same job by its id, also while a subagent works on it. The
answer names a change that came too late for it. An ended job is done again as a
new one.

**A longer job** is done by a subagent the working bot opens. The job stays open
until the subagent has ended, and the answer is what the bot says after reading
its result.

**Stop** on a job ends that job and its subagents. Other jobs go on, and the bot
that asked isn't started for it. The same work isn't sent out again for the same
request until the person asks again. **Stop** in the asking chat ends that turn
and every job it gave. From a chat app a bot reaches only the jobs asked in that
same chat.

**Files** a bot names in a request, and those the work made, arrive as the other
bot's own copies in `from-bots/<job title>/`. A second job with the same title
gets a folder of its own.

**On another computer** the same job runs under the same id. When that computer is
off the request waits, and the answer arrives once it is back. A change or a stop is
sent until that computer confirms it. A job that had already ended there when the
stop arrived keeps that ending on both computers. A bot can't move to another
computer while a job to it or from it is open.

**After a restart** a turn that was cut runs again once, told to check what it did
already, and shows "Resuming after a restart". Cut a second time, the job fails and
says why. Queued jobs, open questions and answers still owed go on.

## Checks

All of them start servers of their own with a fake AI.

```sh
# jobs on one computer, on two linked ones, and with subagents
TAKO_VITEST_E2E=all pnpm exec vp test run apps/server/bot-jobs.e2e.test.ts apps/server/bot-jobs-elsewhere.e2e.test.ts apps/server/job-subagents.e2e.test.ts
# a chief of staff's long job: step caps, approvals, restarts, two jobs for one bot
TAKO_VITEST_E2E=all pnpm exec vp test run apps/server/long-running-chief.e2e.test.ts
# who may reach whom, approvals, stop, routines, other engines
TAKO_VITEST_E2E=all pnpm exec vp test run apps/server/peer-allowlist.e2e.test.ts apps/server/direct-coordination.e2e.test.ts apps/server/direct-coordination-follow-up.e2e.test.ts apps/server/remembered-stop.e2e.test.ts apps/server/routine-delegation.e2e.test.ts apps/server/comms.test.ts
# the job record and what the bots are told
pnpm exec vp test run apps/server/runtime/ apps/server/runtime-coordinator.test.ts apps/server/drivers/agents-proxy.test.ts apps/server/drivers/agents-catalog-wire.test.ts
```

What only a real AI shows, in a disposable home, never the running app: ask one bot
to have a second one make a page, and to pass on a change while it is being made.
There is one conversation between the two, one page with the change in it, and one
answer.
