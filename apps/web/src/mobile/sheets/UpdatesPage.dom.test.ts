// @vitest-environment happy-dom
import { act, createElement, type FunctionComponent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { PlatformContext, type MobilePlatform } from "../platform";
import { UpdatesPage, WhatsNewPage } from "./UpdatesPage";

const MINUTE_MS = 60_000;
const android = { kind: "android", native: true, appVersion: "1.2.9", openExternal: vi.fn(async () => {}) } as unknown as MobilePlatform;
let root: Root, asked: string[], isReachable: boolean;

const shown = () => document.body.textContent ?? "";
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open(Page: FunctionComponent<{ onClose: () => void }>) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => { root.render(createElement(PlatformContext, { value: android }, createElement(Page, { onClose: () => {} }))); });
}
const leave = async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; await later(1_000); };
const press = (words: string) => act(async () => { [...document.querySelectorAll("button")].find((button) => button.textContent?.includes(words))!.click(); });

function answer(path: string): Response {
  if (!isReachable) return Response.json({ error: "no answer" }, { status: 502 });
  if (path === "/api/updates/check") return Response.json({ current: "0.2.29", install: "npm", available: true, latest: "0.2.31", command: "tako update" });
  if (path === "/api/updates/changelog") return Response.json({ v: 1, releases: [{ version: "0.2.31", items: [{ text: "Quieter alerts", area: "phone" }] }] });
  return Response.json({ v: 1, version: "0.2.31", android: { version: "1.2.12", code: 13 } });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  setLocale("en");
  forgetAnswers();
  [asked, isReachable] = [[], true];
  vi.stubGlobal("fetch", async (path: string) => {
    asked.push(path);
    await new Promise((done) => setTimeout(done, 100));
    return answer(path);
  });
});
afterEach(async () => {
  await leave();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the phone's updates page", () => {
  it("shows both versions at once when it opens again within the hour, and asks again after it", async () => {
    await open(UpdatesPage);
    expect(shown().match(/Checking…/g)).toHaveLength(2);
    await later(200);
    for (const words of ["1.2.12 is out", "Server 0.2.29", "0.2.31 is out."]) expect(shown()).toContain(words);
    await leave();
    await open(UpdatesPage);
    for (const words of ["1.2.12 is out", "Server 0.2.29", "0.2.31 is out."]) expect(shown()).toContain(words);
    await later(200);
    expect(asked).toHaveLength(2);
    await leave();
    await later(61 * MINUTE_MS);
    await open(UpdatesPage);
    expect(shown()).toContain("1.2.12 is out");
    await later(200);
    expect(asked).toHaveLength(4);
  });

  it("checks again when the person presses a row that failed", async () => {
    isReachable = false;
    await open(UpdatesPage);
    await later(200);
    expect(shown().match(/Couldn't check for updates/g)).toHaveLength(2);
    isReachable = true;
    await press("Tako 1.2.9");
    await press("Server");
    await later(200);
    for (const words of ["1.2.12 is out", "Server 0.2.29"]) expect(shown()).toContain(words);
  });
});

describe("the phone's What's new page", () => {
  it("shows the notes at once when it opens again", async () => {
    await open(WhatsNewPage);
    await later(200);
    expect(shown()).toContain("Quieter alerts");
    await leave();
    await open(WhatsNewPage);
    expect(shown()).toContain("Quieter alerts");
    await later(200);
    expect(asked).toHaveLength(1);
  });

  it("offers to try again when the notes could not be read", async () => {
    isReachable = false;
    await open(WhatsNewPage);
    await later(200);
    isReachable = true;
    await press("Try again");
    await later(200);
    expect(shown()).toContain("Quieter alerts");
  });
});
