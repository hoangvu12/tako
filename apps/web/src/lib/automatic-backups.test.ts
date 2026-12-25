import { expect, it } from "vite-plus/test";
import type { InstanceInfo } from "@/state/store";
import { automaticBackupList } from "./automatic-backups";

const ai = (instanceId: string, driverKind: string, snapshot: Partial<InstanceInfo["snapshot"]> = {}) => ({
  instanceId, driverKind, displayName: instanceId, models: { default: `${instanceId}-model`, options: [] },
  snapshot: { state: "available", authenticated: true, ...snapshot },
}) as unknown as InstanceInfo;

it("lists the free model only for a bot set to switch to it at a usage limit", () => {
  const ais = [ai("claude", "claudeAgent"), ai("codex", "codex"), ai("free", "opencodeGo", { freeFallback: true })];
  const listed = (limitMode?: "wait" | "ask" | "free") =>
    automaticBackupList({ modelSelection: { instanceId: "claude", model: "claude-model" }, limitMode }, ais, 5).map((one) => one.instanceId);
  expect(listed()).toEqual(["codex"]);
  expect(listed("wait")).toEqual(["codex"]);
  expect(listed("ask")).toEqual(["codex"]);
  expect(listed("free")).toEqual(["codex", "free"]);
});
