import { createElement, useMemo, useReducer } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { expect, vi } from "vite-plus/test";

import { OtherDeviceContext } from "@/lib/other-device";
import type { BotSkill } from "@/state/server-data/bot-skills";
import { BotEditorStore, initialState, reducer, type AppState, type Bot, type InstanceInfo } from "@/state/store";
import { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { useSkillsLine } from "@/components/organisms/skills/use-skills";
import { SkillsSheet } from "@/components/organisms/skills/SkillsSheet";

const engine = (instanceId: string, driverKind: string, displayName: string) => ({ instanceId, driverKind, displayName, access: "subscription", snapshot: { state: "available" }, models: { default: "m", options: [{ id: "m", label: "M" }] } }) as unknown as InstanceInfo;
const ENGINES = [engine("claude", "claudeAgent", "Claude"), engine("codex", "codex", "ChatGPT"), engine("pi", "piAgent", "Pi"), engine("gemini", "geminiAgent", "Gemini"), engine("grok", "grokAgent", "Grok")];

export const skill = (name: string, change: Partial<BotSkill> = {}): BotSkill => ({ name, description: `Does ${name}`, enabled: true, warnings: [], ...change });
export const botNamed = (id: string, name: string): Bot => ({ id, name, color: "blue", modelSelection: { instanceId: "claude", model: "m" }, threadId: `${id}-main`, tasks: [], messages: [] }) as unknown as Bot;

interface Showing {
  bot: Bot;
  instances?: InstanceInfo[];
  device?: { id: string; name: string; offline: boolean } | null;
  line?: boolean;
}

function Page({ bot }: { bot: Bot }) {
  return createElement(SkillsSheet, { bot, derived: useBotSettingsDerived(bot) });
}
function Line({ bot }: { bot: Bot }) {
  return createElement("p", null, useSkillsLine(bot, "claudeAgent"));
}
function App({ bot, instances = ENGINES, device = null, line }: Showing) {
  const [state, dispatch] = useReducer(reducer, { ...initialState, hydrated: true, connected: true, bots: [bot], config: { features: {} } as AppState["config"] });
  const value = useMemo(() => ({ state: { ...state, instances }, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }), [state, instances]);
  return createElement(BotEditorStore, { value, children: createElement(OtherDeviceContext, { value: device }, createElement(line ? Line : Page, { bot })) });
}

let root: Root;
export function openScreen(): void {
  const screen = document.createElement("div");
  document.body.append(screen);
  root = createRoot(screen);
}
export async function closeScreen(): Promise<void> {
  flushSync(() => root.unmount());
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull(), { timeout: 2000, interval: 10 });
  document.body.replaceChildren();
}
export const show = (showing: Showing) => flushSync(() => root.render(createElement(App, showing)));
export const close = () => flushSync(() => root.render(null));

export const until = <Found>(find: () => Found | null | undefined | false): Promise<Found> =>
  vi.waitFor(() => find() || expect.fail(`never showed; on screen: ${document.body.textContent}`), { timeout: 2000, interval: 10 });
export const settled = () => new Promise((done) => setTimeout(done, 120));
export const onScreen = () => document.body.textContent!;
export const says = (text: string) => until(() => onScreen().includes(text));

const readOut = (element: Element) => {
  const read = element.cloneNode(true) as Element;
  for (const hidden of read.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return read.textContent!;
};
const named = (element: Element) => element.getAttribute("aria-label") ?? element.getAttribute("aria-labelledby")?.split(" ").map((id) => document.getElementById(id)?.textContent).join(" ") ?? readOut(element);
export const control = (name: string | RegExp) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => !one.closest("[inert], [data-leaving]") && (typeof name === "string" ? named(one).trim() === name : name.test(named(one))));
export const press = async (name: string | RegExp) => { const found = await until(() => control(name)); flushSync(() => found.click()); };
export const isOn = (name: string) => (control(name) ?? expect.fail(`no ${name} on screen: ${onScreen()}`)).getAttribute("aria-checked") === "true";
export const offers = (name: string) => control(name)?.disabled === false;
export const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string) => flushSync(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});

export interface Asked {
  to: string;
  body: Record<string, unknown> | undefined;
  isLetGo(): boolean;
  reply(body: object, status?: number): void;
}

export function holdEveryRequest(): Asked[] {
  const asked: Asked[] = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
    asked.push({
      to: `${init?.method ?? "GET"} ${String(input)}`,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      isLetGo: () => init?.signal?.aborted === true,
      reply: (body, status = 200) => resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })),
    });
  }));
  return asked;
}
