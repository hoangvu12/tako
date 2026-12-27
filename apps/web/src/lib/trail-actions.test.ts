import { expect, it } from "vite-plus/test";
import type { Action } from "@/state/store";
import { trailForAction } from "./trail-actions";

const fields = (action: Action) => trailForAction(action)?.fields;

it("says that an answer was for always", () => {
  const decision = { type: "decideRequest", threadId: "t1", requestId: "r1", behavior: "allow" } as const;
  expect(fields({ ...decision, always: true })).toMatchObject({ scope: "always" });
  expect(fields({ ...decision, saveRule: true })).toMatchObject({ scope: "always" });
  expect(fields(decision)).toMatchObject({ scope: "once" });
});

it("says which routine run was cancelled", () => {
  expect(fields({ type: "cancelRoutineRun", runId: "run1" })).toEqual({ run: "run1" });
});

it("says which thread was opened", () => {
  expect(fields({ type: "switchTask", botId: "b1", threadId: "t2" })).toMatchObject({ thread: "t2" });
});

it("says which model was chosen", () => {
  expect(fields({ type: "setModel", botId: "b1", selection: { instanceId: "claude", model: "claude-opus-5-6" } })).toMatchObject({ value: "claude-opus-5-6" });
});
