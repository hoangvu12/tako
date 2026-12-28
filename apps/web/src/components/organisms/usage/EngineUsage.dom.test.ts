// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { EngineLimit } from "../../../../../../packages/shared/limit-reset";
import { UsageBars } from "./EngineUsage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LIMITS = "/api/limit-resets", CHECKED_NOW = `${LIMITS}?refresh=1`;
let root: Root | null, host: HTMLDivElement;
let limit: EngineLimit, asked: string[], refused: boolean;

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  [asked, refused, root] = [[], false, null];
  limit = { engine: "claude", name: "Claude", driver: "claude", window: "5-hour", usedPercent: 38, resetsAt: null, blocked: false };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return refused ? Response.json({ error: "forbidden: this session lacks the admin scope" }, { status: 403 }) : Response.json({ checkedAt: 1, engines: [limit] });
  });
  host = document.body.appendChild(document.createElement("div"));
});
afterEach(async () => { await close(); host.remove(); vi.unstubAllGlobals(); });

async function open() {
  root = createRoot(host);
  await act(async () => root!.render(createElement(Fragment, null, createElement(UsageBars, { engine: "claude" }), createElement(UsageBars, { engine: "claude" }))));
  await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
}
async function close() {
  await act(async () => root?.unmount());
  root = null;
}
const happened = (event: object) => act(async () => {
  publishLiveFrame({ kind: "runtime", event } as Parameters<typeof publishLiveFrame>[0]);
  await new Promise((done) => setTimeout(done, 20));
});

it("shows the usage at once when opened again and asks nothing", async () => {
  await open();
  expect(host.textContent).toContain("38% used");
  await close();
  root = createRoot(host);
  await act(async () => root!.render(createElement(UsageBars, { engine: "claude" })));
  expect(host.textContent).toContain("38% used");
  expect(asked).toEqual([LIMITS]);
});

it("asks a session without the right to see limits only once", async () => {
  refused = true;
  await open();
  await close();
  await open();
  await happened({ type: "runtime.error", limit: "engine" });
  expect(asked).toEqual([LIMITS]);
});

describe("after a turn", () => {
  it.each([["names the limit", { limit: "engine" }], ["names the reset", { limitResetsAt: 1 }]])("a refusal that %s has the AI checked, once for every place that shows it", async (_, words) => {
    await open();
    limit = { ...limit, usedPercent: 100, blocked: true };
    await happened({ type: "runtime.error", ...words });
    expect(asked).toEqual([LIMITS, CHECKED_NOW]);
    expect(host.textContent).toContain("Claude: at its limit");
  });

  it("a reply from an AI shown at its limit has it checked, so the warning goes", async () => {
    limit = { ...limit, usedPercent: 100, blocked: true };
    await open();
    limit = { ...limit, usedPercent: 3, blocked: false };
    await happened({ type: "turn.completed", ok: true, providerInstanceId: "claude" });
    expect(asked).toEqual([LIMITS, CHECKED_NOW]);
    expect(host.textContent).toContain("3% used");
  });

  it("nothing else has it checked", async () => {
    limit = { ...limit, usedPercent: 100, blocked: true };
    await open();
    await happened({ type: "turn.completed", ok: true, providerInstanceId: "codex" });
    await happened({ type: "turn.completed", ok: false, providerInstanceId: "claude" });
    await happened({ type: "runtime.error" });
    expect(asked).toEqual([LIMITS]);
  });
});
