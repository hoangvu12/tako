// @vitest-environment happy-dom
import { createElement, Fragment, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { publishLiveFrame, publishMissedFrames } from "@/lib/live-events";
import { resetSessionEnded } from "@/lib/session-ended";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { ChangedList } from "../../../../../../packages/shared/list-changes";
import { SettingsAhead } from "./SettingsAhead";
import { ComputersGroup } from "@/components/organisms/computers/ComputersSettings";
import { HomeGroup } from "@/components/organisms/computers/HomeSettings";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const GARAGE = { id: "0a1b2c3d4e5f", kind: "ssh", name: "Garage box", address: "sam@203.0.113.7:22", alias: "tako-computer-0a1b2c3d4e5f" };
const ATTIC = { ...GARAGE, id: "1a1b2c3d4e5f", name: "Attic box", alias: "tako-computer-1a1b2c3d4e5f" };
const DESKTOP = { name: "tako-vps-aaaaaaaaaaaa", state: "running", vpsAlias: GARAGE.alias, ownerBotId: "b1", ownerName: "Nova", orphaned: false, inUse: false };
const OFF = { on: false, address: null, allowAt: null, trouble: null, backAt: 1 };
const ON = { ...OFF, on: true, address: "https://studio.example.ts.net:8443/hooks" };
const device = (id: string, name: string, self = false) => ({ id, name, self, online: true, alwaysOn: false, platform: "linux" });

let root: Root, answers: Record<string, object>, asked: string[], refused: string | null, held: Promise<void> | null;

function hold(): () => void {
  let release = () => {};
  held = new Promise((done) => { release = () => { held = null; done(); }; });
  return release;
}

beforeEach(() => {
  setLocale("en");
  resetSessionEnded();
  forgetAnswers();
  [asked, refused, held] = [[], null, null];
  const devices = [device("studio", "Studio", true), device("laptop", "Laptop")];
  answers = {
    "/api/devices": { tailnet: true, devices },
    "/api/home": { home: "studio", reachable: true, devices },
    "/api/home/plan?home=studio": { staysBehind: [], moves: null },
    "/api/instant-events": ON,
    "/api/computers": { computers: [GARAGE] },
    "/api/computers/vps": { configured: true, available: true, problem: null, instances: [DESKTOP] },
  };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET", path = String(input);
    asked.push(`${method} ${path}`);
    await held;
    if (refused) return Response.json({ error: refused }, { status: 503 });
    if (method === "PUT" && path === "/api/instant-events") return Response.json(answers[path] = JSON.parse(String(init!.body)).on ? ON : OFF);
    return Response.json(answers[path] ?? {});
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  flushSync(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const PAGE = () => createElement(Fragment, null, createElement(HomeGroup), createElement(ComputersGroup));
const show = (page: ReactNode) => flushSync(() => root.render(page));
const close = () => show(null);
const settled = () => new Promise((done) => setTimeout(done, 120));
const onScreen = () => document.body.textContent!;
const until = <Found>(find: () => Found | null | undefined | false): Promise<Found> =>
  vi.waitFor(() => find() || expect.fail(`never showed; on screen: ${onScreen()}`), { timeout: 2000, interval: 10 });
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (name: string) => { const found = await until(() => button(name)); flushSync(() => found.click()); };
const changed = (list: ChangedList) => publishLiveFrame({ kind: "list.changed", list });
const EVERYTHING = ["Studio", "studio.example.ts.net", "Garage box", "Nova's desktop"];
const showsEverything = () => EVERYTHING.every((text) => onScreen().includes(text));

it("the Computer page, opened a second time, shows everything at once and asks nothing", async () => {
  show(PAGE());
  await until(showsEverything);
  await settled();
  const before = asked.length;
  close();
  show(PAGE());
  expect(showsEverything()).toBe(true);
  await settled();
  expect(asked.slice(before)).toEqual([]);
});

it("opened for the first time from open Settings, the Computer page is complete at once", async () => {
  show(createElement(Fragment, null, createElement(SettingsAhead), createElement(HomeGroup)));
  await until(() => onScreen().includes("studio.example.ts.net"));
  await settled();
  const before = asked.length;
  show(createElement(Fragment, null, createElement(SettingsAhead), PAGE()));
  expect(showsEverything()).toBe(true);
  await settled();
  expect(asked.slice(before)).toEqual([]);
});

it.each([
  ["computers", "/api/computers", { computers: [GARAGE, ATTIC] }, "Attic box"],
  ["bot-desktops", "/api/computers/vps", { configured: true, available: true, problem: null, instances: [{ ...DESKTOP, ownerName: "Quill" }] }, "Quill's desktop"],
  ["home", "/api/home", { home: null, reachable: false, devices: [device("studio", "Studio", true), device("laptop", "Laptop")] }, "Not chosen"],
  ["instant-events", "/api/instant-events", { ...ON, address: "https://laptop.example.ts.net:8443/hooks" }, "laptop.example.ts.net"],
] as const)("a change of %s made elsewhere shows by itself on the open page", async (list, path, next, shows) => {
  show(PAGE());
  await until(showsEverything);
  await settled();
  answers[path] = next;
  changed(list);
  await until(() => onScreen().includes(shows));
});

it("while the first answers are on their way every group and button is there, and nothing can be switched yet", async () => {
  const release = hold();
  show(PAGE());
  for (const text of ["Home device", "Instant events"]) expect(onScreen()).toContain(text);
  expect(document.querySelector("[role=combobox]")).toBeNull();
  expect(button("Instant events")!.disabled).toBe(true);
  expect(document.querySelector('[data-panel-action="add-computer"]')).not.toBeNull();
  expect(document.querySelectorAll('[data-settings-block="computers"] [aria-busy]')).toHaveLength(1);
  release();
  await until(showsEverything);
});

it("instant events turn off at once, their address with them, and both come back with the reason when it fails", async () => {
  show(PAGE());
  await until(showsEverything);
  const isOn = () => button("Instant events")!.getAttribute("aria-checked");
  const release = hold();
  await press("Instant events");
  await until(() => !onScreen().includes("studio.example.ts.net"));
  expect(isOn()).toBe("false");
  refused = "Tailscale isn't running.";
  release();
  await until(() => onScreen().includes("Tailscale isn't running."));
  expect([isOn(), onScreen().includes("studio.example.ts.net")]).toEqual(["true", true]);
});

it("a computer that could not be removed stays, and its window says why", async () => {
  show(PAGE());
  await until(showsEverything);
  await press("Remove Garage box");
  refused = "Home didn't answer.";
  const confirm = await until(() => [...document.querySelectorAll<HTMLButtonElement>('[data-panel-modal="remove-computer"] button')].find((one) => one.textContent === "Remove"));
  flushSync(() => confirm.click());
  await until(() => document.querySelector('[data-panel-modal="remove-computer"]')?.textContent?.includes("Home didn't answer."));
  expect(document.querySelector(`[data-computer-row="${GARAGE.id}"]`)).not.toBeNull();
});

it("a refresh that fails keeps the page and says so where nothing moves", async () => {
  show(PAGE());
  await until(showsEverything);
  const rows = document.querySelectorAll(".list-row").length;
  refused = "down";
  publishMissedFrames();
  await until(() => button("Couldn't refresh. Try again"));
  expect(showsEverything()).toBe(true);
  expect(document.querySelectorAll(".list-row")).toHaveLength(rows);
});
