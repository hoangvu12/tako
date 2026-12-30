// @vitest-environment happy-dom
import { act, createElement } from "react";
import { beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type InstanceInfo } from "@/state/store";
import { mounted } from "@/testing/mounted";
import { ModelOrAutomatic } from "./ModelOrAutomatic";

const CODEX: InstanceInfo = {
  instanceId: "codex", driverKind: "codex", displayName: "Codex", access: "subscription",
  snapshot: { state: "available", version: "1.0.0", authenticated: true }, models: { default: "", options: [] },
};
const DID_NOT_GO_THROUGH = "The check didn't go through. Try again in a moment.";
const onScreen = () => document.body.textContent!;
const press = (name: string) => act(async () => { [...document.querySelectorAll("button")].find((button) => button.textContent === name)!.click(); });

beforeEach(() => setLocale("en"));

it("says that a check for an AI's models did not go through, until one does", async () => {
  const refreshModels = vi.fn(async () => {}).mockRejectedValue(new TypeError("Failed to fetch"));
  const value = { state: { ...initialState, instances: [CODEX] }, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels };
  await mounted(createElement(BotEditorStore, { value, children: createElement(ModelOrAutomatic, {
    picked: { instanceId: "codex", model: "" }, isOffered: () => true, automaticHint: "", label: "Backup", onPick: () => {},
    row: (button) => createElement("button", { ...button, type: "button" }, "Backup"),
  }) }));
  await press("Backup");
  await press("Check again");
  expect(onScreen()).toContain(DID_NOT_GO_THROUGH);
  refreshModels.mockResolvedValue(undefined);
  await press("Check again");
  expect(onScreen()).not.toContain(DID_NOT_GO_THROUGH);
});
