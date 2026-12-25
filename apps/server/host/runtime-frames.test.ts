import { expect, it } from "vite-plus/test";
import type { RuntimeEvent } from "../contracts.ts";
import { createRuntimeFrames } from "./runtime-frames.ts";

const base = (threadId = "chat") => ({ eventId: "e", provider: "fake", threadId, turnId: "turn", createdAt: "2026-01-01T00:00:00.000Z" });
const thinking = (threadId?: string): RuntimeEvent => ({ ...base(threadId), type: "content.delta", streamKind: "reasoning_text", delta: "Weighing both dates" });
const toolDone: RuntimeEvent = { ...base(), type: "item.completed", itemType: "tool", itemId: "call", ok: true, output: "4,000 rows" };

it("shows thinking again at once after a step cleared it, and leaves out the frames in between", () => {
  const frames = createRuntimeFrames();
  const shown = { type: "content.delta", streamKind: "reasoning_text", threadId: "chat", turnId: "turn", delta: "" };
  expect(frames.frameForPages(thinking())).toMatchObject(shown);
  expect(frames.frameForPages(thinking())).toBeNull();
  expect(frames.frameForPages(thinking("other"))).toMatchObject({ ...shown, threadId: "other" });
  frames.frameForPages({ ...base(), type: "item.updated", itemType: "reasoning", tokens: 40 });
  expect(frames.frameForPages(thinking())).toBeNull();
  frames.frameForPages(toolDone);
  expect(frames.frameForPages(thinking())).toMatchObject(shown);
});

it("sends a tool step without its details and reply text whole", () => {
  const frames = createRuntimeFrames();
  const started: RuntimeEvent = { ...base(), type: "item.started", itemType: "tool", itemId: "call", title: "Bash", summary: "cat payroll.csv",
    input: "{\"command\":\"cat payroll.csv\"}", step: { activity: "command", target: "payroll.csv" } };
  const wire = (event: RuntimeEvent) => JSON.parse(JSON.stringify(frames.frameForPages(event)));
  expect(wire(started)).toEqual({ ...base(), type: "item.started", itemType: "tool", itemId: "call", title: "Bash" });
  expect(wire(toolDone)).toEqual({ ...base(), type: "item.completed", itemType: "tool", itemId: "call", ok: true });
  const piece: RuntimeEvent = { ...base(), type: "content.delta", streamKind: "assistant_text", delta: "Friday is cheaper." };
  const reply: RuntimeEvent = { ...base(), type: "item.completed", itemType: "assistant_text", text: "Friday is cheaper." };
  expect([wire(piece), wire(piece), wire(reply)]).toEqual([piece, piece, reply]);
});
