// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { CardSealKey } from "../../../../../../packages/shared/saved-secrets";
import { control, press, says, settled, type, until } from "@/components/organisms/skills/testing/skills-screen";
import { BotEditorStore, initialState, type AppState } from "@/state/store";
import { KeyRow } from "./KeyRow";

const SERVER_SEALER: string = "../../../../../server/card-seal.ts";
const { createCardSealer } = await import(/* @vite-ignore */ SERVER_SEALER) as { createCardSealer(): { publicKey(): CardSealKey } };
const sealKey = createCardSealer().publicKey();
const KEY = "sk-ant-api03-ZZtestSECRET0123456789";
const SAVED = { anthropic: { configured: true, last4: "6789" } };

let root: Root, asked: string[], answers: Array<{ body: object; status?: number }>;

function open(id: "anthropic" | "opencodeGo", config: object = {}): void {
  const value = { state: { ...initialState, config, instances: [] } as unknown as AppState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(KeyRow, { id }) })));
}
async function enterKey(): Promise<void> {
  const field = document.querySelector<HTMLInputElement>("input")!;
  type(field, KEY);
  flushSync(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await until(() => asked.length);
  await settled();
}
const answerTheQuestion = async (words: string) => {
  const button = await until(() => [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog]:not([data-leaving]) button")].find((one) => one.textContent === words));
  flushSync(() => button.click());
  await settled();
};

beforeEach(() => {
  asked = [];
  answers = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const { pathname } = new URL(String(input), "http://app");
    if (pathname === "/api/seal-key") return Response.json({ sealKey });
    if (pathname !== "/api/keys/test" && pathname !== "/api/config") return Response.json({});
    asked.push(pathname);
    const { body, status } = answers.shift() ?? { body: SAVED };
    return Response.json(body, { status });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  flushSync(() => root.unmount());
  await vi.waitFor(() => expect(document.querySelector("[role=alertdialog]")).toBeNull(), { timeout: 2000, interval: 10 });
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("a key saved in Settings → API keys", () => {
  it("tests a key before saving it", async () => {
    answers = [{ body: { ok: true, check: "models", result: "works" } }, { body: SAVED }];
    open("anthropic");
    await enterKey();
    expect(asked).toEqual(["/api/keys/test", "/api/config"]);
  });

  it.each([
    ["wrong key", { ok: false, reason: "rejected", result: "wrong_key" }],
    ["no credit", { ok: false, reason: "credits", result: "no_credit" }],
    ["not checked", { ok: false, reason: "unreachable", result: "unreachable" }],
  ])("saves nothing on its own after a %s verdict", async (_name, verdict) => {
    answers = [{ body: verdict }];
    open("anthropic");
    await enterKey();
    expect(asked).toEqual(["/api/keys/test"]);
  });

  it("saves a provider key the server checks itself without testing it first", async () => {
    answers = [{ body: { opencodeGo: { configured: true } } }];
    open("opencodeGo");
    await enterKey();
    expect(asked).toEqual(["/api/config"]);
  });

  it("removes a key once, after a failed try", async () => {
    answers = [{ body: { error: "busy" }, status: 409 }, { body: { anthropic: { configured: false } } }];
    open("anthropic", SAVED);
    await press("Remove");
    await answerTheQuestion("Remove");
    await until(() => document.querySelector("[role=alert]") && !document.querySelector("[role=alertdialog]"));
    const remove = control("Remove")!;
    remove.click();
    remove.click();
    await answerTheQuestion("Remove");
    expect(asked).toEqual(["/api/config", "/api/config"]);
  });

  it("asks before removing a saved key, and keeps it when the person says no", async () => {
    open("anthropic", SAVED);
    await press("Remove");
    await says("stops working until you paste it again");
    await answerTheQuestion("Cancel");
    expect(asked).toEqual([]);
  });
});
