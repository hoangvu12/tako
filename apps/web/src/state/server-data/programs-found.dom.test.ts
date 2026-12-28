// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { BotEditorStore, initialState, type InstanceInfo } from "@/state/store";
import { useProgramsFound } from "./ai-apps";
import { forgetAnswers } from "./kept-answers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => forgetAnswers());
afterEach(() => vi.unstubAllGlobals());

const Programs = () => createElement("p", null, useProgramsFound("claude").value?.join(", "));

it("finds the program of an AI app that was installed after the last look, and asks nothing before that", async () => {
  let candidates: string[] = [], asked = 0;
  vi.stubGlobal("fetch", async () => { asked += 1; return Response.json({ candidates }); });
  const host = document.createElement("div");
  const open = async (state: "missing" | "available") => {
    const root = createRoot(host);
    const instances = [{ instanceId: "claude", snapshot: { state } }] as unknown as InstanceInfo[];
    const store = { state: { ...initialState, instances }, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
    await act(async () => root.render(createElement(BotEditorStore, { value: store, children: createElement(Programs) })));
    await act(async () => { await new Promise((done) => setTimeout(done, 100)); });
    const shown = host.textContent;
    await act(async () => root.unmount());
    return shown;
  };
  await open("missing");
  await open("missing");
  expect(asked).toBe(1);
  candidates = ["/bin/claude"];
  expect(await open("available")).toBe("/bin/claude");
});
