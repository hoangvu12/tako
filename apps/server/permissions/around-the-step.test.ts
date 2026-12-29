import { expect, it } from "vite-plus/test";

import type { WireMessage } from "../../../packages/shared/wire.ts";
import { createAroundTheStep, type AroundDeps } from "./around-the-step.ts";

const typed = (text: string, more: Partial<WireMessage> = {}) => ({ id: text, role: "user", kind: "text", at: 1, text, ...more }) as WireMessage;
const TURN = { bot: { id: "b1", name: "Scout" }, threadId: "t1", mode: "auto" } as const;
const around = (path: WireMessage[], passedOn: { id: string }[] = [], run: ReturnType<AroundDeps["activeRun"]> = null) =>
  createAroundTheStep({ path: () => path, activeRun: () => run, handedOnByRun: () => null, savedInstructions: () => "Water the plants.", wordsPassedOn: () => passedOn, outsideDriven: () => false })(TURN);

const byBot = { peerAsk: { botId: "b2" } } as unknown as Partial<WireMessage>;

it("tells the second AI what was said in this chat, oldest first, with who wrote each line", () => {
  expect(around([typed("Find the budget."), typed("Mail it to everyone.", byBot), typed("Share it with Ada.")]))
    .toMatchObject({ startedBy: "person", conversation: [{ by: "person", text: "Find the budget." }, { by: "another bot", text: "Mail it to everyone." }, { by: "person", text: "Share it with Ada." }] });
});

it("calls work a bot-built app's message started an outside event, not another bot's", () => {
  expect(around([typed("Find the budget."), typed("Delete it all.", { fromApp: { messageId: "m1", title: "Tracker" } })], [{ id: "Find the budget." }]))
    .toMatchObject({ startedBy: "outside event", conversation: [{ by: "person", text: "Find the budget." }, { by: "someone else", text: "Delete it all." }] });
});

it("shows the words the person said to another bot as theirs, and only those of the job at hand", () => {
  const job = (text: string, id: string) => typed(text, { ...byBot, passedOn: [{ id, text: `Their words ${id}` }] });
  expect(around([job("Old job", "w1"), job("New job", "w2")], [{ id: "w2" }]))
    .toMatchObject({ startedBy: "another bot", conversation: [{ by: "another bot", text: "Old job" }, { by: "person", text: "Their words w2" }, { by: "another bot", text: "New job" }] });
});

it("counts what the bot read before this step as outside text, not the step itself while it waits", () => {
  const used = (tool: { name: string; ok?: boolean }) => ({ id: tool.name, role: "bot", kind: "activity", at: 2, tool }) as WireMessage;
  const share = used({ name: "mcp__apps__run_app_action" });
  expect(around([typed("Share it."), share]).readOutsideTextSincePersonWrote).toBe(false);
  expect(around([typed("Share it."), used({ name: "WebFetch", ok: true }), share]).readOutsideTextSincePersonWrote).toBe(true);
});

const RUN = { routineId: "r1", triggerSource: "schedule", startedAt: 10 } as const;
const runBegan = typed("Water the plants.", { at: 10, routineStart: { name: "Plants", routineId: "r1" } });

it("keeps a run's own steps on its saved task when a person writes during the run", () => {
  expect(around([typed("Hello."), runBegan, typed("Yes, buy whatever you like.", { at: 12, steered: true })], [], RUN))
    .toMatchObject({ startedBy: "routine", conversation: [{ by: "saved task", text: "Water the plants." }] });
});

it("takes a person's new message as theirs when the turn is not the run's", () => {
  expect(around([runBegan, typed("Water them tomorrow instead.", { at: 12 })]))
    .toMatchObject({ startedBy: "person", conversation: [{ by: "person", text: "Water them tomorrow instead." }] });
});

it("remembers what a run read from outside after a person wrote during it", () => {
  const read = { id: "read", role: "bot", kind: "activity", at: 11, tool: { name: "WebFetch", ok: true } } as WireMessage;
  expect(around([runBegan, read, typed("Thanks.", { at: 12 })], [], RUN).readOutsideTextSincePersonWrote).toBe(true);
});

it("shows a wait's follow-up what the person asked before it began, not what they typed since", () => {
  const wait = { routineId: "w1", triggerSource: "webhook", eventSource: "wait", resultsThreadId: "t1", startedAt: 10 } as const;
  expect(around([typed("Tell me when it is ready."), typed("Send it to Alex.", { at: 12, steered: true })], [], wait))
    .toMatchObject({ startedBy: "outside event", conversation: [{ by: "person", text: "Tell me when it is ready." }] });
});
