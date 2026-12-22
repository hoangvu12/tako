// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { summaryOf } from "../../../../../apps/server/designs/store";
import type { Design } from "../../../../../packages/shared/design/design";
import { ferryJob, sharedPartsJob, stepsOf, type LandedBlock } from "../../../../../scripts/testing/design-jobs";

class FixtureEventSource {
  static opened: FixtureEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string; lastEventId?: string }) => void) | null = null;
  constructor(readonly url: string) { FixtureEventSource.opened.push(this); }
  close() {}
}

const job = ferryJob("ferry", "bot");
const blocks = stepsOf(job).flatMap(({ block }) => block ?? []);
const [first, second, third, fourth] = blocks as [LandedBlock, LandedBlock, LandedBlock, LandedBlock];
const answers: Record<string, unknown> = {
  "/api/instances": { instances: [] },
  "/api/config": {},
  "/api/routines": { routines: [], runs: [] },
  "/api/webhooks": { webhooks: [], attempts: [] },
};

const { StoreProvider, useStore } = await import("@/state/store");
const { useLiveDesign } = await import("./live-design");

let onServer: Design | null = null;
let chatRenders = 0;
let shown!: ReturnType<typeof useLiveDesign>;
let root: Root;
let cursor = 0;

function Chat() {
  useStore();
  chatRenders++;
  return null;
}
function Shown() {
  shown = useLiveDesign("bot", "ferry", 0);
  return null;
}
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const send = async (frame: object, id = `run:${++cursor}`) => {
  FixtureEventSource.opened[0]!.onmessage!({ data: JSON.stringify(frame), lastEventId: id });
  await settle();
};
const land = ({ design, change }: LandedBlock) => {
  onServer = design;
  return send({ kind: "design.changed", botId: "bot", design: summaryOf(design), change, by: { threadId: "thread" } });
};
const show = async (isShown: boolean) => {
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Chat), isShown ? createElement(Shown) : null)));
  await settle();
};

beforeAll(async () => {
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", (path: string) => {
    const isDesign = path === "/api/bots/bot/designs/ferry";
    const answer = isDesign ? onServer : path.startsWith("/api/bots?") ? { bots: [], groups: [] } : answers[path.replace(/\?since=[^&]*$/, "")] ?? {};
    return Promise.resolve(new Response(JSON.stringify(answer ?? { error: "no Design" }), { status: answer ? 200 : 404 }));
  });
  root = createRoot(document.createElement("div"));
  await show(false);
  await send({ kind: "hello", resumed: false, cursor: "run:0" });
});
beforeEach(async () => {
  await show(false);
  onServer = job.design;
  await show(true);
});
afterAll(() => {
  root.unmount();
  vi.unstubAllGlobals();
});

it("shows each block as it lands, without the chat being drawn again", async () => {
  const before = chatRenders;
  await land(first);
  expect(shown.play!.design).toEqual(first.design);
  expect(shown.workers).toEqual(["thread"]);
  await land(second);
  expect(shown.play!.design).toEqual(second.design);
  expect(chatRenders).toBe(before);
});

it("ends on the server's Design after it missed a block", async () => {
  await land(first);
  onServer = second.design;
  await land(third);
  expect(shown.play!.design).toEqual(third.design);
  await land(fourth);
  expect(shown.play!.design).toEqual(fourth.design);
});

it("ends on the server's Design after the connection was gone for the rest of the job", async () => {
  await land(first);
  onServer = blocks.at(-1)!.design;
  await send({ kind: "hello", resumed: false, cursor: `run:${cursor}` });
  await vi.waitFor(() => { expect(shown.play!.design).toEqual(blocks.at(-1)!.design); });
});

it("ends on the server's Design after the Device that keeps it was away", async () => {
  await land(first);
  onServer = blocks.at(-1)!.design;
  await send({ kind: "lists.stale", relayedFrom: "laptop" });
  await vi.waitFor(() => { expect(shown.play!.design).toEqual(blocks.at(-1)!.design); });
});

it("shows a change of a Shared part and of a named value in every placement", async () => {
  const [placed, taller, recolored] = stepsOf(sharedPartsJob("ferry", "bot")).flatMap(({ block }) => block ?? []).slice(1) as [LandedBlock, LandedBlock, LandedBlock];
  const buttons = () => Object.values(shown.play!.design.nodes).filter(({ name }) => name === "Button").map(({ height, background }) => [height, background]);
  onServer = stepsOf(sharedPartsJob("ferry", "bot"))[0]!.block!.design;
  await send({ kind: "hello", resumed: false, cursor: `run:${cursor}` });
  await land(placed);
  expect(buttons()).toEqual([[54, "#0b6e8f"], [54, "#0b6e8f"]]);
  await land(taller);
  await land(recolored);
  expect(buttons()).toEqual([[72, "#f26a4b"], [72, "#f26a4b"]]);
});

it("says that a Design was deleted", async () => {
  await land(first);
  onServer = null;
  await send({ kind: "design.deleted", botId: "bot", designId: "ferry" });
  expect(shown.problem).toBe("gone");
});

it("takes a new name at once, and keeps it once the Design is gone", async () => {
  await show(false);
  await show(true);
  onServer = { ...first.design, name: "Island hopper" };
  await send({ kind: "design.changed", botId: "bot", design: summaryOf(onServer), change: { nodes: {} } });
  expect(shown.name).toBe("Island hopper");
  onServer = null;
  await send({ kind: "design.deleted", botId: "bot", designId: "ferry" });
  expect(shown.name).toBe("Island hopper");
});
