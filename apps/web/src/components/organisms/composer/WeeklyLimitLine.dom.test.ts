// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { resetServerCompat } from "@/lib/server-compat";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { useAllowanceNotice } from "@/state/server-data/usage-allowance";
import type { AllowanceReport } from "../../../../../../packages/shared/spend";
import { WeeklyLimitLine } from "./WeeklyLimitLine";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 86_400_000;
let root: Root | null;
let host: HTMLDivElement;
let report: Pick<AllowanceReport, "level" | "saver" | "resetAt">, notice: "near" | "over" | null;
let asked: string[], saverRefused: boolean;

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  resetServerCompat();
  report = { level: "over", saver: false, resetAt: Date.now() + DAY };
  [notice, asked, saverRefused] = ["over", [], false];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path.startsWith("/api/usage")) asked.push(`${init?.method ?? "GET"} ${path}`);
    if (path.endsWith("/saver")) {
      if (saverRefused) return Response.json({ error: "Server unreachable" }, { status: 503 });
      report = { ...report, saver: true };
    }
    if (path.endsWith("/seen")) notice = null;
    return Response.json(path.includes("/notice") ? { notice } : path.startsWith("/api/usage") ? report : {});
  });
  host = document.body.appendChild(document.createElement("div"));
  root = null;
});
afterEach(async () => { await close(); host.remove(); vi.unstubAllGlobals(); });

const says = (words: string | RegExp) => vi.waitFor(() => act(async () => expect(host.textContent).toMatch(words)));
async function open(screen: () => ReturnType<typeof createElement> | null = () => createElement(WeeklyLimitLine, { onSeeUsage: vi.fn() })) {
  root = createRoot(host);
  await act(async () => root!.render(createElement(screen)));
}
async function close() {
  await act(async () => root?.unmount());
  root = null;
}
const pressSaver = () => act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Saver mode")!.click());
const usageChanged = () => act(async () => { publishLiveFrame({ kind: "list.changed", list: "usage" }); await new Promise((done) => setTimeout(done, 80)); });

it("shows the reached limit at once in the next chat and asks nothing, and asks again once usage changed", async () => {
  await open();
  await says("Saver mode");
  await close();
  await open();
  expect(host.textContent).toContain("Saver mode");
  expect(asked).toEqual(["GET /api/usage/allowance"]);
  report = { ...report, level: "ok" };
  await usageChanged();
  await vi.waitFor(() => act(async () => expect(host.textContent).toBe("")));
  expect(asked).toHaveLength(2);
});

it("says that Saver mode is on once it is", async () => {
  await open();
  await says("Saver mode");
  await pressSaver();
  await says(/saver mode (is )?on/i);
  expect(asked).toContain("POST /api/usage/allowance/saver");
});

it("says beside the limit that Saver mode could not be turned on, and no longer the next time a limit is reached", async () => {
  saverRefused = true;
  await open();
  await says("Saver mode");
  await pressSaver();
  await vi.waitFor(() => act(async () => expect(host.querySelector("[role=alert]")?.textContent).toMatch(/saver mode/i)));
  report = { ...report, resetAt: report.resetAt + 7 * DAY };
  await usageChanged();
  expect(host.textContent).toContain("Saver mode");
  expect(host.querySelector("[role=alert]")).toBeNull();
});

it("takes the notice about the limit away as soon as it was seen", async () => {
  await open(() => {
    const allowance = useAllowanceNotice();
    return allowance && createElement("button", { onClick: allowance.seen }, allowance.level);
  });
  await says("over");
  await act(async () => host.querySelector("button")!.click());
  expect(host.textContent).toBe("");
  await vi.waitFor(() => expect(asked).toContain("POST /api/usage/allowance/notice/seen"));
  await usageChanged();
  expect(host.textContent).toBe("");
});
