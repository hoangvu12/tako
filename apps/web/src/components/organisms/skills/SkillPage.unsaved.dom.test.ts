// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { openBotSettings, openSettings } from "@/lib/open-settings";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore, type Action } from "@/state/store";
import { SettingsModal } from "@/components/organisms/settings/SettingsModal";
import { botNamed, control, offers, onScreen, press, says, settled, skill, type, until } from "./testing/skills-screen";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

let root: Root, dispatch: (action: Action) => void, isOpen: boolean, removed: boolean;

function answer(method: string, path: string): Response | Promise<Response> {
  if (path === "/api/auth/session") return Response.json({ kind: "loopback" });
  if (method === "DELETE") { removed = true; return Response.json({ ok: true }); }
  if (path.endsWith("/changes")) return Response.json({ changes: [] });
  if (path.endsWith("/skills/travel")) return Response.json({ text: "Plans trips.", files: [{ path: "prices.md", content: "Look twice." }] });
  if (path.endsWith("/nova/skills")) return Response.json({ skills: removed ? [] : [skill("travel")] });
  if (path.endsWith("/juno/skills")) return Response.json({ skills: [skill("cooking")] });
  if (/^\/api\/(boot|bots$|events)/.test(path)) return new Promise<Response>(() => {});
  return Response.json({});
}

function Settings() {
  const store = useStore();
  dispatch = store.dispatch;
  isOpen = store.state.appSettingsOpen;
  return isOpen ? createElement(SettingsModal) : null;
}

const openSkillsOf = (id: string) => flushSync(() => dispatch(openBotSettings({ id, row: "skills" })));
const field = (file: string) => [...document.querySelectorAll("textarea")].find((one) => one.getAttribute("aria-label") === file && !one.closest("[inert]"));
const isTitled = (title: string) => [...document.querySelectorAll("h2")].some((heading) => heading.textContent === title);
async function edit(file: string, text: string): Promise<void> {
  await until(() => offers(`Edit ${file}`));
  await press(`Edit ${file}`);
  type(await until(() => field(file)), text);
}

beforeEach(async () => {
  setLocale("en");
  forgetAnswers();
  removed = false;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => answer(init?.method ?? "GET", new URL(String(input), "http://app").pathname));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Settings))));
  flushSync(() => {
    dispatch({ type: "hydrate", bots: [botNamed("nova", "Nova"), botNamed("juno", "Juno")], computerControl: {} });
    dispatch({ type: "instances", instances: [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription", snapshot: { state: "available" }, models: { default: "m", options: [{ id: "m", label: "M" }] } }] as never });
  });
  openSkillsOf("nova");
  await press(/^travel/);
  await says("Plans trips.");
});
afterEach(async () => {
  flushSync(() => root.unmount());
  await until(() => !document.querySelector('[role="alertdialog"]'));
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const WAYS_OFF: [way: string, go: () => unknown, isThere: () => unknown][] = [
  ["goes back", () => press("Back"), () => control("Use travel")],
  ["opens the skill's changes", () => press(/^Changes/), () => onScreen().includes("No changes in the last 30 days.")],
  ["picks another page of Settings", () => press("General"), () => isTitled("General")],
  ["follows a link to another page of Settings", () => flushSync(() => dispatch(openSettings("usage"))), () => isTitled("Usage")],
  ["opens another bot's skills", () => openSkillsOf("juno"), () => control("Use cooking")],
  ["closes the window", () => press("Close"), () => !isOpen],
  ["presses Escape", () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })), () => !isOpen],
];

describe.each(WAYS_OFF)("a person who changed a skill's file and %s", (_way, go, isThere) => {
  it("is asked first, and finds the text as it was after Keep editing", async () => {
    await edit("Instructions", "Plans long trips.");
    await go();
    await says("Close Instructions without saving?");
    await press("Keep editing");
    await until(() => !onScreen().includes("without saving?"));
    await settled();
    expect(field("Instructions")?.value).toBe("Plans long trips.");
  });

  it("gets there after Close without saving", async () => {
    await edit("Instructions", "Plans long trips.");
    await go();
    await press("Close without saving");
    await until(isThere);
    expect(field("Instructions")).toBeUndefined();
  });
});

it("asks about each changed file by its name", async () => {
  await edit("Instructions", "Plans long trips.");
  await edit("prices.md", "Look three times.");
  await press("Back");
  await says("Close Instructions without saving?");
  await press("Close without saving");
  await says("Close prices.md without saving?");
  await press("Keep editing");
  await settled();
  expect([field("Instructions"), field("prices.md")?.value]).toEqual([undefined, "Look three times."]);
});

it("asks nothing when the text is as it was, or went with the skill the person removed", async () => {
  await press("Edit Instructions");
  await press("Back");
  await until(() => control("Use travel"));
  await press(/^travel/);
  await edit("Instructions", "Plans long trips.");
  await press("Remove this skill");
  await press("Remove");
  await says("No skills yet.");
  await settled();
  expect(onScreen()).not.toContain("without saving?");
});
