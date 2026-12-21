import { expect, it } from "vite-plus/test";
import type { RuntimeEvent } from "../contracts.ts";
import { createCutOffContinue, MAX_CUT_CONTINUES } from "./cut-off-continue.ts";

function harness(blocked = false) {
  const started: string[] = [];
  const settled: string[] = [];
  const guard = createCutOffContinue({ botOf: () => "bot-1", cannotStartNow: () => blocked, later: (run) => run(),
    carryOn: async (_botId, _threadId, note) => { started.push(note); }, carryOnSettled: (threadId) => settled.push(threadId) });
  const turn = async (stopReason: string, text = "Here are the first rows of the table") => {
    for (const event of [
      { type: "turn.started", threadId: "t1" },
      { type: "item.completed", threadId: "t1", itemType: "assistant_text", text },
      { type: "turn.completed", threadId: "t1", ok: true, stopReason },
    ]) guard.onEvent(event as RuntimeEvent);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { started, settled, turn, guard };
}

it("never continues a turn the bot ended, whatever it said", async () => {
  const { started, turn } = harness();
  await turn("end_turn", "Done. I'll check the inbox next.");
  expect(started).toEqual([]);
});

it("continues a reply the provider cut at its output limit, at most twice per message, and reports each one settled", async () => {
  const { started, settled, turn, guard } = harness();
  for (let i = 0; i < MAX_CUT_CONTINUES + 1; i += 1) await turn("max_tokens");
  expect(started).toHaveLength(MAX_CUT_CONTINUES);
  expect(started[0]).toContain("cut off at the output limit");
  expect(settled).toEqual(["t1", "t1"]);
  expect(guard.carryOnPending("t1")).toBe(false);
});

it("starts nothing when the chat cannot take a turn now", async () => {
  const { started, settled, turn } = harness(true);
  await turn("length");
  expect(started).toEqual([]);
  expect(settled).toEqual(["t1"]);
});
