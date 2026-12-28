// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState } from "@/state/store";
import type { MissingDevices } from "../../../../../../packages/shared/device-link";
import type { BatteryReport } from "../../../../../../packages/shared/spend";
import { control, holdEveryRequest, press, type, type Asked } from "@/components/organisms/skills/testing/skills-screen";
import { BatteryCard } from "./BatteryCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KNOWN = "GET /api/usage/battery?read=known", NOW = "GET /api/usage/battery?read=now", CAPS = "PUT /api/usage/caps";
const store = { state: initialState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
const LAPTOP = { id: "laptop-c", name: "laptop-c" };
const report = (tokens: number, heard: MissingDevices = {}): BatteryReport => ({
  from: "", to: "", basis: "tokens", totalUsd: 0, totalTokens: tokens, rows: [{ kind: "bot", id: "nova", name: "Nova", usd: 0, tokens, share: 1 }], ...heard,
});
const STILL_ASKING = { missingDevices: [], notAskedYet: [LAPTOP] }, ALL_HEARD = { missingDevices: [] };

let root: Root, asked: Asked[];
beforeEach(() => {
  forgetAnswers();
  asked = holdEveryRequest();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  vi.useRealTimers();
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const settled = () => act(() => new Promise((done) => setTimeout(done, 80)));
const open = () => act(async () => root.render(createElement(BotEditorStore, { value: store, children: createElement(BatteryCard) })));
const leave = () => act(async () => root.render(null));
const reply = async (body: object, status = 200) => { asked.at(-1)!.reply(body, status); await settled(); };
const questions = () => asked.map(({ to }) => to);
const text = () => document.body.textContent!;
const usageChanged = async () => { publishLiveFrame({ kind: "list.changed", list: "usage" }); await settled(); };

it("shows what was known at once, then what every device says, and asks nothing when opened again", async () => {
  await open();
  await reply(report(1_000, STILL_ASKING));
  expect(text()).toContain("1k");
  expect(text()).toContain("Checking…");
  await reply(report(3_000, ALL_HEARD));
  expect(text()).toContain("3k");
  expect(text()).not.toContain("Checking…");
  await leave();
  await open();
  expect(text()).toContain("3k");
  expect(questions()).toEqual([KNOWN, NOW]);
});

it("left before every device answered, asks them again when it opens", async () => {
  await open();
  await reply(report(1_000, STILL_ASKING));
  await leave();
  await open();
  expect(text()).toContain("1k");
  expect(questions()).toEqual([KNOWN, NOW, NOW]);
  await reply(report(3_000, ALL_HEARD));
  expect(text()).toContain("3k");
  expect(text()).not.toContain("Checking…");
});

it("asks a device that could not be reached again at the next opening", async () => {
  await open();
  await reply(report(1_000, STILL_ASKING));
  await reply(report(1_000, { missingDevices: [LAPTOP] }));
  expect(text()).toContain("laptop-c can't be reached");
  await leave();
  await open();
  expect(questions()).toEqual([KNOWN, NOW, NOW]);
});

it("asks again when it opens hours later, because the last seven days have moved on", async () => {
  await open();
  await reply(report(1_000));
  await leave();
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 5 * 3_600_000 });
  await open();
  expect(text()).toContain("1k");
  expect(questions()).toEqual([KNOWN, NOW]);
});

it("changes that come faster than the devices answer never keep an answer from showing, and the last one is asked about", async () => {
  await open();
  await reply(report(1_000, STILL_ASKING));
  await usageChanged();
  await usageChanged();
  expect(questions()).toEqual([KNOWN, NOW]);
  await reply(report(2_000, ALL_HEARD));
  expect(text()).toContain("2k");
  expect(questions()).toEqual([KNOWN, NOW, NOW]);
  await reply(report(3_000, ALL_HEARD));
  expect(text()).toContain("3k");
  await usageChanged();
  expect(text()).toContain("3k");
  await reply(report(4_000, ALL_HEARD));
  expect(text()).toContain("4k");
  expect(questions()).toEqual([KNOWN, NOW, NOW, NOW]);
});

it("keeps what was known when asking the devices fails, and stops saying it is checking", async () => {
  await open();
  await reply(report(1_000, STILL_ASKING));
  await reply({ error: "down" }, 500);
  expect(text()).toContain("1k");
  expect(text()).toContain("Couldn't refresh");
  expect(text()).toContain("laptop-c can't be reached");
  expect(text()).not.toContain("Checking…");
  await press("Couldn't refresh. Try again");
  await reply(report(3_000, ALL_HEARD));
  expect(text()).toContain("3k");
  expect(text()).not.toContain("Couldn't refresh");
});

it("shows a weekly cap once it is saved, and says why when it is not", async () => {
  await open();
  await reply(report(1_000));
  await press(/^Nova/);
  await press("Set a cap");
  type(document.querySelector("input")!, "5");
  await press("Save");
  await settled();
  expect(asked.at(-1)).toMatchObject({ to: CAPS, body: { kind: "bot", id: "nova", usd: 5 } });
  await reply({ error: "The caps file is locked." }, 409);
  expect(text()).toContain("The caps file is locked.");
  const askedAgain = asked.at(-1)!;
  expect(askedAgain.to).toBe(NOW);
  askedAgain.reply(report(1_000));
  await settled();
  await press("Save");
  await settled();
  await reply({ ok: true });
  expect(text()).toContain("$5.00");
  expect(control("Save")).toBeUndefined();
});
