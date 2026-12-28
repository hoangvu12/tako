// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { CardSealKey } from "../../../../../../packages/shared/saved-secrets";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type useStore } from "@/state/store";
import { KeyField } from "./KeyField";
import { KeyRow } from "./KeyRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SERVER_SEALER: string = "../../../../../server/card-seal.ts";
const { createCardSealer } = await import(/* @vite-ignore */ SERVER_SEALER) as { createCardSealer(): { publicKey(): CardSealKey } };
const sealKey = createCardSealer().publicKey();
const NEW_KEY = "sk-ant-api03-ZZtestSECRET0123456789";
const config = { anthropic: { configured: true, last4: "9z9z" } };

let host: HTMLElement, root: Root, checks: number, saves: number;
let verdict: Promise<Response>;

const until = (expectation: () => void) => vi.waitFor(async () => { await act(async () => {}); expectation(); });
const click = (find: () => Element | null | undefined) => act(async () => { (find() as HTMLElement).click(); });
const field = () => document.querySelector<HTMLInputElement>("input")!;
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
  field().dispatchEvent(new Event("input", { bubbles: true }));
});
const refusal = () => Promise.resolve(Response.json({ ok: false, reason: "rejected", result: "wrong_key" }));
const showsRefusal = () => expect(document.querySelector("[role=alert]")).not.toBeNull();
const cancel = () => [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Cancel");

async function renderKey(Part: typeof KeyRow | typeof KeyField) {
  const value = { state: { ...initialState, config, instances: [] }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} } as unknown as ReturnType<typeof useStore>;
  await act(async () => root.render(createElement(BotEditorStore, { value: value as never, children: createElement(Part, { id: "anthropic" }) })));
}

async function submitReplacement() {
  await click(() => document.querySelector("[data-key-replace]"));
  await until(() => expect(field()).not.toBeNull());
  await type(NEW_KEY);
  await act(async () => { field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
}

beforeEach(() => {
  setLocale("en");
  checks = 0;
  saves = 0;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => {
    const path = String(input);
    if (path.endsWith("/api/seal-key")) return Response.json({ sealKey });
    if (path.endsWith("/api/keys/test")) { checks += 1; return verdict; }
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

describe.each([["window", KeyRow], ["inline field", KeyField]])("cancelling a replacement key in the %s", (_name, Part) => {
  it("leaves the saved key without the refused key's verdict", async () => {
    verdict = refusal();
    await renderKey(Part);
    await submitReplacement();
    await until(showsRefusal);
    await click(cancel);
    await until(() => expect(field()).toBeNull());
    expect(host.textContent).not.toContain("Didn't work");
  });

  it.each([["", false], [" and the field was cleared", true]])("does not save a key that was still being checked%s", async (_when, clearFirst) => {
    let pass!: (answer: Response) => void;
    verdict = new Promise((resolve) => { pass = resolve; });
    await renderKey(Part);
    await submitReplacement();
    await until(() => expect(checks).toBe(1));
    if (clearFirst) await type("");
    await click(cancel);
    pass(Response.json({ ok: true, check: "models", result: "works" }));
    await until(() => expect(field()).toBeNull());
    verdict = refusal();
    await submitReplacement();
    await until(showsRefusal);
    expect(saves).toBe(0);
  });
});
