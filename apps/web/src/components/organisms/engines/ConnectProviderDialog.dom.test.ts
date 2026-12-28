// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { BotEditorStore, initialState } from "@/state/store";
import type { CardSealKey } from "../../../../../../packages/shared/saved-secrets";
import { ConnectProviderDialog } from "./ConnectProviderDialog";

const SERVER_SEALER: string = "../../../../../server/card-seal.ts";
const { createCardSealer } = await import(/* @vite-ignore */ SERVER_SEALER) as { createCardSealer(): { publicKey(): CardSealKey } };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const groq = { id: "groq", label: "Groq", section: "fast", wire: "openai", baseUrl: "", listModels: "openai", offered: true, modelCount: 3, connected: [] } as unknown as ComponentProps<typeof ConnectProviderDialog>["provider"];
const store = { state: initialState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const sealKey = createCardSealer().publicKey();
let root: Root;
let checks: Array<(result: unknown) => void>;
const field = () => document.querySelector<HTMLInputElement>("[data-connect-key]")!;
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
  field().dispatchEvent(new Event("input", { bubbles: true }));
});
const check = async (asked: number) => {
  await act(async () => { document.querySelector<HTMLButtonElement>("[data-connect-check]")!.click(); });
  await vi.waitFor(() => expect(checks).toHaveLength(asked));
};
const answer = (index: number, result: unknown) => act(async () => { checks[index]!(result); });
const resultNote = () => document.querySelector("[data-connect-check-result]")?.textContent ?? "";
const noCredit = { ok: true, models: [], source: "provider", result: "no_credit" };

beforeEach(async () => {
  checks = [];
  vi.stubGlobal("fetch", async (path: string) => path === "/api/seal-key" ? json({ sealKey })
    : new Promise((resolve) => { checks.push((result) => resolve(json(result))); }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(BotEditorStore, { value: store, children: createElement(ConnectProviderDialog, { provider: groq, place: "computer", onClose: vi.fn() }) })));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

it("shows nothing about a key that was changed while it was being checked", async () => {
  await type("gsk_first");
  await check(1);
  await type("gsk_second");
  const shown = new Set<string>();
  const watch = new MutationObserver(() => { if (resultNote()) shown.add(resultNote()); });
  watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  await answer(0, noCredit);
  await check(2);
  await answer(1, { ok: true, models: [], source: "provider", result: "works" });
  await vi.waitFor(() => expect(resultNote()).toContain("Key works"));
  watch.disconnect();
  expect([...shown]).toEqual([resultNote()]);
});
