import { expect, it } from "vite-plus/test";
import type { RuntimeEvent } from "../contracts.ts";
import { PersonStops } from "../person-stops.ts";
import { createCutOffContinue, MAX_CUT_CONTINUES } from "./cut-off-continue.ts";

function harness(held = false) {
  const started: string[] = [];
  const settled: string[] = [];
  const guard = createCutOffContinue({ botOf: () => "bot-1", held: () => held, busy: () => false, deliversUnseen: () => false, later: (run) => run(),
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

it("starts nothing when the person stopped the chat or wrote in it", async () => {
  const { started, settled, turn } = harness(true);
  await turn("length");
  expect(started).toEqual([]);
  expect(settled).toEqual(["t1"]);
});

function racing() {
  const stops = new PersonStops();
  const timers: Array<() => void> = [];
  const started: string[] = [];
  const guard = createCutOffContinue({ botOf: () => "bot-1", held: (threadId) => stops.holds(threadId), busy: () => false, deliversUnseen: () => false, later: (run) => { timers.push(run); },
    carryOn: async (_botId, _threadId, note) => { started.push(note); }, carryOnSettled: () => {} });
  const send = (event: Record<string, unknown>) => {
    if (event.type === "turn.started") stops.turnStarted("t1", event.turnId as string);
    guard.onEvent({ threadId: "t1", ...event } as RuntimeEvent);
  };
  const turn = (turnId: string, stopReason: string) => {
    send({ type: "turn.started", turnId });
    send({ type: "item.completed", turnId, itemType: "assistant_text", text: "Here are the first rows of the table" });
    send({ type: "turn.completed", turnId, ok: true, stopReason });
  };
  const fire = async (index: number) => { timers[index]!(); await new Promise((resolve) => setImmediate(resolve)); };
  return { stops, started, guard, turn, fire };
}

it("starts nothing for a cut turn the person stopped once a newer turn has started and ended", async () => {
  const { stops, started, guard, turn, fire } = racing();
  stops.stop("t1", "A", false);
  turn("A", "max_tokens");
  turn("B", "end_turn");
  await fire(0);
  expect(started).toEqual([]);
  expect(guard.carryOnPending("t1")).toBe(false);
});

it("continues a newer turn's own cut, never the older one's", async () => {
  const { started, guard, turn, fire } = racing();
  turn("A", "max_tokens");
  turn("B", "max_tokens");
  await fire(0);
  expect(started).toEqual([]);
  expect(guard.carryOnPending("t1")).toBe(true);
  await fire(1);
  expect(started).toHaveLength(1);
  expect(guard.carryOnPending("t1")).toBe(false);
});
