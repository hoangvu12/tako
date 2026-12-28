// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type Action, type Bot } from "@/state/store";
import { BotContextMenu } from "./SidebarBotMenu";

const bot = (id: string, section?: string): Bot => ({
  id, threadId: `${id}-thread`, name: id, title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "fake", model: "m" }, messages: [], ...(section ? { section } : {}),
});

let root: Root, dispatched: Action[], newSectionFor: string[];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", async (path: string) => Response.json(path === "/api/devices" ? { devices: [] } : path === "/api/auth/session" ? { kind: "loopback" } : {}));
  setLocale("en");
  forgetAnswers();
  [dispatched, newSectionFor] = [[], []];
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function openMenuOf(botId: string, sections: string[], bots: Bot[]) {
  const value = { state: { ...initialState, bots, sections }, dispatch: (action: Action) => { dispatched.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const menu = createElement(BotContextMenu, { menu: { botId, x: 0, y: 0 }, onClose() {}, onArchive() {}, onDelete() {}, onNewSection: (id: string) => { newSectionFor.push(id); } });
  await act(async () => root.render(createElement(BotEditorStore, { value, children: menu })));
}
const items = (within: ParentNode) => [...within.querySelectorAll<HTMLButtonElement>("[role^=menuitem]")];
const press = async (name: string) => { await act(async () => { items(document).find((item) => item.textContent === name)!.click(); }); };

it("moves a bot to a section, out to Unassigned, or into a new one", async () => {
  await openMenuOf("dodo", ["Work", "Home"], [bot("atlas"), bot("dodo", "Work")]);
  await act(async () => { document.querySelector<HTMLButtonElement>("[data-bot-menu-move]")!.click(); });
  const choices = items(document.querySelector("[data-bot-menu-flyout=move]")!);
  expect(choices.map((item) => [item.textContent, item.getAttribute("aria-checked")])).toEqual([["Work", "true"], ["Home", "false"], ["Unassigned", "false"], ["Create section", null]]);
  await press("Home");
  await press("Unassigned");
  expect(dispatched).toEqual([
    { type: "updateBot", botId: "dodo", patch: { section: "Home" } },
    { type: "updateBot", botId: "dodo", patch: { section: "" } },
  ]);
  await press("Create section");
  expect(newSectionFor).toEqual(["dodo"]);
});

it("offers Move to new section, with no list of sections, while there are none", async () => {
  await openMenuOf("atlas", [], [bot("atlas"), bot("bea")]);
  expect(document.querySelector("[data-bot-menu-move]")).toBeNull();
  await press("Move to new section");
  expect(newSectionFor).toEqual(["atlas"]);
});
