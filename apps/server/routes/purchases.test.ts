import { mkdtempSync, rmSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { TurnMode } from "../../../packages/shared/permissions.ts";
import { READ_ONLY_STEP } from "../ask-first.ts";
import { flushDecisionLog } from "../decision-log.ts";
import { createOutboundHold } from "../outbound-hold.ts";
import { OutboundRequestService } from "../outbound-requests.ts";
import type { EarlierRefusal, StepDecision } from "../permissions/decide.ts";
import { purchaseGate } from "../purchase-gate.ts";
import { ScriptRun } from "../script-run.ts";
import { CONFIRM_PURCHASE_PATH, createPurchaseRoutes } from "./purchases.ts";

const asksThem = async (): Promise<StepDecision> => ({ outcome: "card", send: { key: "order" }, allowed: () => {} });

const summary = { merchant: "Acme", items: [{ name: "Kettle", quantity: 1 }], total: "$45.00" };

const folders: string[] = [];
afterEach(async () => {
  for (const folder of folders.splice(0)) {
    await flushDecisionLog(folder);
    rmSync(folder, { recursive: true, force: true });
  }
});

function ask(mode: TurnMode, body: unknown = { summary }, script?: ScriptRun, refused?: EarlierRefusal) {
  const dataDir = mkdtempSync(join(tmpdir(), "purchase-route-"));
  folders.push(dataDir);
  const cards: Array<{ title?: string; requestId?: string }> = [];
  const store = {
    appendMessage: (_threadId: string, message: { card: { title?: string; requestId?: string } }) => { cards.push(message.card); return { ...message, id: `m${cards.length}` }; },
    messagesFor: () => [], patchMessage: () => null, setTaskActivity: () => null, taskByThread: () => ({ busy: true }),
  };
  const outboundRequests = new OutboundRequestService();
  const hold = createOutboundHold({ purchases: purchaseGate, emailCards: { ask: () => "" }, store: store as never, dataDir, outboundRequests, holdMs: 1_000, notify: () => {} });
  const route = createPurchaseRoutes({ hold, bot: () => ({ id: "b1", name: "Scout", color: "green" }) as never, mode: () => mode, decide: asksThem, refusedBeforeInSchedule: async () => refused });
  const sent: Array<{ status: number; body: Record<string, unknown> }> = [];
  const json = ((_res: ServerResponse, status: number, payload: Record<string, unknown>) => { sent.push({ status, body: payload }); }) as never;
  const done = route({ method: "POST", path: CONFIRM_PURCHASE_PATH, res: {} as ServerResponse, json, botId: "b1", threadId: "t1", readBody: async () => body, browserSession: "route-s2", script });
  return { done, sent, cards, answer: (behavior: "allow" | "deny") => outboundRequests.resolve({ threadId: "t1", requestId: cards[0]!.requestId!, behavior }) };
}

describe("confirm_purchase in each mode", () => {
  it("is confirmed at once at Full access, with no card", async () => {
    const { done, sent, cards } = ask("full");
    await done;
    expect(sent).toEqual([{ status: 200, body: { text: expect.stringMatching(/^This purchase is confirmed/) } }]);
    expect(cards).toEqual([]);
    expect(purchaseGate.spend("route-s2")).toBe(true);
  });

  it("waits on the person's card at Supervised", async () => {
    const { done, sent, cards, answer } = ask("supervised");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toEqual([]);
    expect(cards).toMatchObject([{ title: "Confirm purchase" }]);
    expect(purchaseGate.spend("route-s2")).toBe(false);
    answer("allow");
    await done;
    expect(sent).toEqual([{ status: 200, body: { text: expect.stringMatching(/^The person confirmed this purchase/) } }]);
    expect(purchaseGate.spend("route-s2")).toBe(true);
  });

  it("is refused in words for a Read-only bot, with no card", async () => {
    const { done, sent, cards } = ask("read-only");
    await done;
    expect(sent).toEqual([{ status: 409, body: { error: READ_ONLY_STEP } }]);
    expect(cards).toEqual([]);
    expect(purchaseGate.spend("route-s2")).toBe(false);
  });
});

describe("confirm_purchase in a script a schedule runs by itself", () => {
  const scheduled = () => new ScriptRun("Scout", { title: "Tea", code: "" }, { saved: { id: "s1", scheduleInstructions: "Order tea." } });

  it("is confirmed at once at Full access, as in a chat", async () => {
    const { done, sent } = ask("full", undefined, scheduled());
    await done;
    expect(sent).toMatchObject([{ status: 200 }]);
    expect(purchaseGate.spend("route-s2")).toBe(true);
  });

  it.each<TurnMode>(["auto", "supervised"])("stops at %s with no card and no purchase", async (mode) => {
    const { done, sent, cards } = ask(mode, undefined, scheduled());
    await done;
    expect(sent).toEqual([{ status: 409, body: { error: expect.stringContaining("needs the person's yes") } }]);
    expect(cards).toEqual([]);
    expect(purchaseGate.spend("route-s2")).toBe(false);
  });
});

it("tells a scheduled script about the no to this same order, so it is not asked for again", async () => {
  const { done, sent, cards } = ask("auto", undefined, new ScriptRun("Scout", { title: "Tea", code: "" }, { saved: { id: "s1", scheduleInstructions: "Order tea." } }), { text: "The person already said no", earlierAnswer: "said-no" });
  await done;
  expect(sent).toEqual([{ status: 409, body: { error: "The person already said no" } }]);
  expect(cards).toEqual([]);
});

describe("confirm_purchase", () => {
  it("a Cancel gives the browser nothing", async () => {
    const { done, sent, cards, answer } = ask("supervised");
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    answer("deny");
    await done;
    expect(sent[0]).toMatchObject({ status: 409 });
    expect(purchaseGate.spend("route-s2")).toBe(false);
  });

  it("still waits for the person's tap when the call asks to buy without asking", async () => {
    const { done, sent, cards, answer } = ask("supervised", { summary, without_asking: true, quote: "just buy it, no need to ask me first" });
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(sent).toEqual([]);
    expect(purchaseGate.spend("route-s2")).toBe(false);
    answer("deny");
    await done;
  });

  it("refuses a summary without a total, with no card", async () => {
    const { done, sent, cards } = ask("supervised", { summary: { merchant: "Acme", items: [{ name: "Kettle", quantity: 1 }] } });
    await done;
    expect(sent[0]).toMatchObject({ status: 400, body: { error: expect.stringMatching(/total/) } });
    expect(cards).toEqual([]);
  });
});
