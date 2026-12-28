// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale, t } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { KeptValue } from "../../../../../../packages/shared/kept-values";
import { KeptChoicesOf, KeptVersions } from "./KeptRows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const from = (device: string): KeptValue => ({ id: device, of: "contact", name: "", entry: "Ana", from: device, at: 0 });

let kept: KeptValue[], refuses: boolean | string, asked: string[], host: HTMLDivElement, root: Root;
const rows = () => [...host.querySelectorAll("[data-kept-value]")].map((row) => row.querySelector("span")!.textContent);
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 80)); });
const open = () => act(async () => { root = createRoot(host); root.render(createElement(KeptVersions, { of: "contact", entry: "ana" })); });
const leave = () => act(async () => root.unmount());
const press = async (label: string) => {
  await act(async () => { [...host.querySelectorAll("button")].find((button) => button.textContent === label)!.click(); });
  await settle();
};

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  kept = [from("Desk"), from("Laptop")];
  refuses = false;
  asked = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${path}`);
    if (refuses === true || (refuses && path.includes(refuses))) return Response.json({ error: "This value is no longer kept." }, { status: 404 });
    const [, id] = /^\/api\/kept-values\/(\w+)/.exec(path) ?? [];
    if (id) kept = kept.filter((one) => one.id !== id);
    return Response.json({ kept });
  });
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(async () => { await leave(); host.remove(); vi.unstubAllGlobals(); });

it("opened again, shows the other devices' versions at once and asks nothing", async () => {
  await open();
  await settle();
  expect(rows()).toHaveLength(2);
  await leave();
  await open();
  expect(rows()).toHaveLength(2);
  await settle();
  expect(asked).toEqual(["GET /api/kept-values"]);
});

it("asks again when a contact changed, and keeps the rows when that fails", async () => {
  await open();
  await settle();
  refuses = true;
  act(() => publishLiveFrame({ kind: "list.changed", list: "contacts" }));
  await settle();
  expect(asked).toHaveLength(2);
  expect(rows()).toHaveLength(2);
  refuses = false;
  kept = [from("Desk")];
  act(() => publishLiveFrame({ kind: "list.changed", list: "contacts" }));
  await settle();
  expect(rows()).toHaveLength(1);
});

it("takes one version, and says on its row why it could not", async () => {
  await open();
  await settle();
  await press("Use this");
  expect(asked).toContain("POST /api/kept-values/Desk/use");
  expect(rows()).toHaveLength(1);
  refuses = true;
  await press("Remove");
  expect(asked).toContain("DELETE /api/kept-values/Laptop");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("This value is no longer kept.");
});

it("answers a row that stands for two old pictures one after the other, and keeps the reason when the second fails", async () => {
  kept = ["first", "second"].map((id) => ({ id, of: "setting", name: "profile.avatarUrl", entry: "", from: "Desk", at: 0, value: id }));
  refuses = "second";
  await act(async () => { root = createRoot(host); root.render(createElement(KeptChoicesOf, { titles: [t("settings.profile.avatar.choose")] })); });
  await settle();
  expect(rows()).toHaveLength(1);
  await press("Remove");
  expect(asked.filter((one) => one.startsWith("DELETE"))).toEqual(["DELETE /api/kept-values/first", "DELETE /api/kept-values/second"]);
  expect(rows()).toHaveLength(1);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("This value is no longer kept.");
});
