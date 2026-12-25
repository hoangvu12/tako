// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { CardSealKey } from "../../../../../packages/shared/saved-secrets";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type useStore } from "@/state/store";
import { KeyRow } from "./KeyRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SERVER_SEALER: string = "../../../../server/card-seal.ts";
const { createCardSealer } = await import(/* @vite-ignore */ SERVER_SEALER) as { createCardSealer(): { publicKey(): CardSealKey } };
const sealKey = createCardSealer().publicKey();
const NEW_KEY = "sk-ant-api03-ZZtestSECRET0123456789";
const config = { anthropic: { configured: true, last4: "9z9z" } };

let host: HTMLElement, root: Root, saves: number;
let verdict: Promise<Response>;

const settle = () => act(async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const click = async (find: () => Element | null | undefined) => { await act(async () => { (find() as HTMLElement).click(); }); await settle(); };
const cancel = () => [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Cancel");

async function pasteReplacement(compact: boolean) {
  const value = { state: { ...initialState, config, instances: [] }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} } as unknown as ReturnType<typeof useStore>;
  await act(async () => root.render(createElement(BotEditorStore, { value: value as never, children: createElement(KeyRow, { id: "anthropic", compact }) })));
  await click(() => document.querySelector("[data-key-replace]"));
  const input = document.querySelector<HTMLInputElement>("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, NEW_KEY);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  await settle();
}

beforeEach(() => {
  setLocale("en");
  saves = 0;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => {
    const path = String(input);
    if (path.endsWith("/api/seal-key")) return Response.json({ sealKey });
    if (path.endsWith("/api/keys/test")) return verdict;
    if (path.endsWith("/api/config")) saves += 1;
    return Response.json(config);
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe.each([["dialog", true], ["inline row", false]])("cancelling a replacement key in the %s", (_name, compact) => {
  it("leaves the saved key without the refused key's verdict", async () => {
    verdict = Promise.resolve(Response.json({ ok: false, reason: "rejected", result: "wrong_key" }));
    await pasteReplacement(compact);
    expect(document.querySelector("[role=alert]")).not.toBeNull();
    await click(cancel);
    expect(host.textContent).not.toContain("Didn't work");
  });

  it("does not save a key that was still being checked", async () => {
    let pass!: (answer: Response) => void;
    verdict = new Promise((resolve) => { pass = resolve; });
    await pasteReplacement(compact);
    await click(cancel);
    pass(Response.json({ ok: true, check: "models", result: "works" }));
    await settle();
    expect(saves).toBe(0);
    expect(document.querySelector<HTMLButtonElement>("[data-key-replace]")!.disabled).toBe(false);
  });
});
