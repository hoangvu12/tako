// @vitest-environment happy-dom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, reducer, type AppState, type Bot, type InstanceInfo } from "@/state/store";
import type { BotApprovals, PermissionSettings } from "../../../../../../packages/shared/permissions";
import { PermissionsPane } from "./PermissionsSettings";
import { ApprovalsRow } from "@/components/organisms/bot-panel/ApprovalsRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const engine = (instanceId: string, driverKind: string, displayName: string, more: Partial<InstanceInfo> = {}) => ({
  instanceId, driverKind, displayName, snapshot: { state: "available", authenticated: true },
  models: { default: "big", options: [{ id: "big", label: `${displayName} Big` }, { id: "quick", label: `${displayName} Quick` }] },
  capabilities: { permissionCheck: true }, quickCheckModel: "quick", ...more,
}) as unknown as InstanceInfo;
const claude = engine("claude", "claudeAgent", "Claude");
const hermes = engine("hermes", "hermesAgent", "Hermes");
const oldCodex = engine("old-codex", "codex", "Codex", { capabilities: { permissionCheck: true, runsStepsWithoutAsking: true } });
const codex = engine("codex", "codex", "Codex", { capabilities: { permissionCheck: true, runsStepsWithoutAsking: false } });
const antigravity = engine("antigravity", "antigravityAgent", "Antigravity", { capabilities: { permissionCheck: false, runsStepsWithoutAsking: true }, quickCheckModel: undefined });
const bot = (more: Partial<Bot> = {}) => ({ id: "nova", name: "Nova", modelSelection: { instanceId: "claude", model: "big" }, ...more }) as unknown as Bot;

let root: Root;
let saved: PermissionSettings;
let sent: unknown[];
beforeEach(() => {
  setLocale("en");
  saved = { mode: "auto", checkingModel: null, rules: { askFirst: [], neverAsk: [] } };
  sent = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    if (String(input).split("?")[0] === "/api/config" && init?.method === "PATCH") {
      const patch = JSON.parse(String(init.body)) as { permissions: Partial<PermissionSettings> };
      sent.push(patch);
      saved = { ...saved, ...patch.permissions };
      return Response.json({ permissions: saved });
    }
    return Response.json({ kind: "loopback", scopes: ["admin", "client"] });
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

function Page({ start }: { start: AppState }) {
  const [state, dispatch] = useReducer(reducer, start);
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children: createElement(PermissionsPane) });
}
const open = (config: Partial<PermissionSettings> = {}, instances = [claude, hermes, antigravity]) => act(async () => root.render(createElement(Page, {
  start: { ...initialState, connected: true, instances, config: { permissions: { ...saved, ...config } } as AppState["config"] },
})));
const pill = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("[role=combobox]")].find((one) => one.getAttribute("aria-label") === name)!;
const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];
const pick = async (name: string, choice: string) => {
  await act(async () => pill(name).click());
  await act(async () => options().find((option) => option.textContent!.startsWith(choice))!.click());
};
const page = () => document.body.textContent!;
const checkingModel = () => document.querySelector<HTMLButtonElement>('button[aria-label^="Checking model: "]')!;
const picker = () => [...document.querySelectorAll('[role="dialog"][aria-label="Checking model"]')].at(-1)!;
const tabs = () => [...picker().querySelectorAll('[role="tab"]')].map((one) => one.getAttribute("aria-label"));
const tab = (name: string) => picker().querySelector<HTMLButtonElement>(`[role="tab"][aria-label="${name}"]`)!;
const menuRow = (name: string) => [...picker().querySelectorAll<HTMLButtonElement>("button[aria-pressed]")].find((one) => (one.getAttribute("aria-label") ?? one.textContent)!.startsWith(name))!;

it("starts on Auto with the checking model on Automatic, and both rule lists empty", async () => {
  await open();
  expect(pill("Mode").textContent).toBe("Auto");
  expect(page()).toContain("A second AI checks each action. You get a card only when it finds a risk.");
  expect(checkingModel().textContent).toBe("Automatic");
  expect([...document.querySelectorAll("[data-permission-rule]")]).toEqual([]);
  expect(page()).not.toContain("Rules only apply with Auto");
});

it("offers the three modes, each with the line that says what the person will notice", async () => {
  await open();
  await act(async () => pill("Mode").click());
  expect(options().map((option) => option.textContent)).toEqual([
    "AutoA second AI checks each action. You get a card only when it finds a risk.",
    "Full accessNothing is checked and nothing asks, paying and deleting included.",
    "SupervisedYou get a card before every change. Reading never asks.",
  ]);
});

it.each([["Full access", "full", "With Full access, rules only apply to the check-in"], ["Supervised", "supervised", "Rules only apply with Auto"]] as const)("saves %s for every bot and says where the rules still count", async (name, mode, says) => {
  await open();
  await pick("Mode", name);
  await act(() => vi.waitFor(() => expect(pill("Mode").textContent).toBe(name)));
  expect(sent).toEqual([{ permissions: { mode } }]);
  expect(page()).toContain(says);
});

it("picks the checking model in the model picker, from the AIs that can check, and goes back to Automatic", async () => {
  await open();
  await act(async () => checkingModel().click());
  expect(tabs()).toEqual(["Starred", "Claude", "Hermes"]);
  expect(menuRow("Automatic").getAttribute("aria-pressed")).toBe("true");
  expect(menuRow("Automatic").textContent).toContain("A quick model from the AI account each bot uses");
  await act(async () => tab("Hermes").click());
  await act(async () => menuRow("Hermes Big").click());
  await act(() => vi.waitFor(() => expect(checkingModel().textContent).toBe("Hermes Big")));
  expect(sent).toEqual([{ permissions: { checkingModel: { instanceId: "hermes", model: "big" } } }]);
  expect(page()).toContain("Hermes checks for every bot.");

  await act(async () => checkingModel().click());
  expect(menuRow("Hermes Big").getAttribute("aria-pressed")).toBe("true");
  await act(async () => menuRow("Automatic").click());
  await act(() => vi.waitFor(() => expect(checkingModel().textContent).toBe("Automatic")));
  expect(sent.at(-1)).toEqual({ permissions: { checkingModel: null } });
});

function row(theBot: Bot, mode: PermissionSettings["mode"], picked: BotApprovals[] = []) {
  const state = { ...initialState, connected: true, instances: [claude, hermes, antigravity, oldCodex, codex], config: { permissions: { mode, checkingModel: null } } as AppState["config"] };
  const value = { state, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(ApprovalsRow, { bot: theBot, onChange: (approvals) => picked.push(approvals) }) })));
}
const note = () => document.querySelector("[role=note]")?.textContent ?? null;

it("a bot follows Settings until the person makes it read-only", async () => {
  const picked: BotApprovals[] = [];
  await row(bot(), "auto", picked);
  expect(pill("Approvals").textContent).toBe("Same as Settings");
  await pick("Approvals", "Read-only");
  expect(picked).toEqual(["read-only"]);
});

it("says what Auto can't check on an AI the server reports as running its own commands unasked, and nothing on one that asks", async () => {
  await row(bot({ modelSelection: { instanceId: "old-codex", model: "big" } }), "auto");
  expect(note()).toBe("On Codex, Auto can't check the commands and files the AI runs itself. Apps, the browser and computers are checked.");
  for (const instanceId of ["codex", "hermes", "claude"]) {
    await row(bot({ modelSelection: { instanceId, model: "big" } }), "auto");
    expect(note()).toBeNull();
  }
});

it("says it for an engine that can't run the second AI at all, in Supervised's words when that is the mode, and not in Full access", async () => {
  const onAntigravity = bot({ modelSelection: { instanceId: "antigravity", model: "big" } });
  await row(onAntigravity, "auto");
  expect(note()).toContain("On Antigravity, Auto can't check");
  await row(onAntigravity, "supervised");
  expect(note()).toBe("On Antigravity, Supervised can't ask before the commands and files the AI runs itself. Apps, the browser and computers ask first.");
  await row(onAntigravity, "full");
  expect(note()).toBeNull();
});

it("says what Read-only can't stop on such an engine, in every mode, and nothing on an engine it covers", async () => {
  const readOnlyOnOldCodex = bot({ approvals: "read-only", modelSelection: { instanceId: "old-codex", model: "big" } });
  for (const mode of ["auto", "supervised", "full"] as const) {
    await row(readOnlyOnOldCodex, mode);
    expect(note()).toBe("On Codex, Read-only can't stop the commands and files the AI runs itself. Apps, the browser and computers are refused.");
  }
  await row(bot({ approvals: "read-only" }), "full");
  expect(note()).toBeNull();
});
