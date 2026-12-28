// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { resetLaunchesForTests } from "@/lib/release-notes";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { PlatformContext, type MobilePlatform } from "./platform";
import { PhoneUpdatedLine } from "./PhoneUpdatedLine";

const android = { kind: "android", native: true, appVersion: "1.2.13", openExternal: async () => {} } as unknown as MobilePlatform;
const launch = { offline: false, newest: "0.2.35" };
const releases = () => [launch.newest, "0.2.34", "0.2.33", "0.2.32"].map((version) => ({ version, date: "2026-11-27", items: [{ text: `Phone line ${version}`, area: "phone", kind: "fixed" }] }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root, saved: Map<string, string>;
const linesShown = () => [...document.body.querySelectorAll("li")].map((line) => line.textContent);
async function render() {
  await act(async () => { root.render(createElement(PlatformContext, { value: android }, createElement(PhoneUpdatedLine))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

beforeEach(() => {
  saved = new Map();
  setLocale("en");
  openApp({ wasUpdated: true });
  launch.offline = false;
  launch.newest = "0.2.35";
  saved.set("tako-whats-new:phone-release", "0.2.32");
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value), removeItem: (key: string) => void saved.delete(key) });
  vi.stubGlobal("fetch", async () => (launch.offline ? Response.json({ error: "offline" }, { status: 502 }) : Response.json({ v: 1, releases: releases() })));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

function openApp({ wasUpdated }: { wasUpdated: boolean }) {
  saved.set("tako-whats-new:phone", wasUpdated ? "1.2.12" : "1.2.13");
  resetLaunchesForTests();
  forgetAnswers();
}
const reopen = () => { act(() => root.unmount()); root = createRoot(host); openApp({ wasUpdated: false }); };

describe("PhoneUpdatedLine on every 5th version", () => {
  it("shows nothing for releases that are not a multiple of 5", async () => {
    launch.newest = "0.2.34";
    await render();
    expect(linesShown()).toEqual([]);
  });

  it("opens one sheet at 0.2.35 with every line since the last release it showed, then not again", async () => {
    await render();
    expect(linesShown()).toEqual(["Phone line 0.2.35", "Phone line 0.2.34", "Phone line 0.2.33"]);
    reopen();
    await render();
    expect(linesShown()).toEqual([]);
  });

  it("shows the notes on the next launch when the changelog could not be read on the first, then not again", async () => {
    launch.offline = true;
    await render();
    expect(linesShown()).toEqual([]);
    reopen();
    launch.offline = false;
    await render();
    expect(linesShown()).toEqual(["Phone line 0.2.35", "Phone line 0.2.34", "Phone line 0.2.33"]);
    reopen();
    await render();
    expect(linesShown()).toEqual([]);
  });

  it("shows nothing when the phone did not update, even if a release is out", async () => {
    openApp({ wasUpdated: false });
    await render();
    expect(linesShown()).toEqual([]);
  });

  it("shows nothing on a fresh install", async () => {
    saved.delete("tako-whats-new:phone-release");
    await render();
    expect(linesShown()).toEqual([]);
  });
});
