import { expect, it } from "vite-plus/test";

import type { WireMessage } from "../../../packages/shared/wire.ts";
import { createAroundTheStep } from "./around-the-step.ts";

const typed = (text: string, more: Partial<WireMessage> = {}) => ({ id: text, role: "user", kind: "text", at: 1, text, ...more }) as WireMessage;
const TURN = { bot: { id: "b1", name: "Scout" }, threadId: "t1", mode: "auto" } as const;
const around = (path: WireMessage[], passedOn: { id: string }[] = []) =>
  createAroundTheStep({ path: () => path, activeRun: () => null, handedOnByRun: () => null, savedInstructions: () => undefined, wordsPassedOn: () => passedOn, outsideDriven: () => false })(TURN);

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
