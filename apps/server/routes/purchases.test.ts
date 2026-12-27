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
import { purchaseGate } from "../purchase-gate.ts";
import { CONFIRM_PURCHASE_PATH, createPurchaseRoutes } from "./purchases.ts";

const summary = { merchant: "Acme", items: [{ name: "Kettle", quantity: 1 }], total: "$45.00" };

function call(body: unknown, answer: Promise<{ ok: true; approved: true } | { ok: false; text: string }> = Promise.resolve({ ok: true, approved: true })) {
  const confirmPurchase = vi.fn(() => answer);
  const route = createPurchaseRoutes({ hold: { confirmPurchase }, bot: () => ({ id: "b1", name: "Scout", color: "green" }) as never, mode: () => "auto" });
  const sent: Array<{ status: number; body: Record<string, unknown> }> = [];
  const json = ((_res: ServerResponse, status: number, payload: Record<string, unknown>) => { sent.push({ status, body: payload }); }) as never;
  const done = route({ method: "POST", path: CONFIRM_PURCHASE_PATH, res: {} as ServerResponse, json, botId: "b1", threadId: "t1", readBody: async () => body, browserSession: "route-s1" });
  return { done, sent, confirmPurchase };
}

const folders: string[] = [];
afterEach(async () => {
  for (const folder of folders.splice(0)) {
    await flushDecisionLog(folder);
    rmSync(folder, { recursive: true, force: true });
  }
});

function ask(mode: TurnMode) {
  const dataDir = mkdtempSync(join(tmpdir(), "purchase-route-"));
  folders.push(dataDir);
  const cards: Array<{ title?: string; requestId?: string }> = [];
  const store = {
    appendMessage: (_threadId: string, message: { card: { title?: string; requestId?: string } }) => { cards.push(message.card); return { ...message, id: `m${cards.length}` }; },
    messagesFor: () => [], patchMessage: () => null, setTaskActivity: () => null, taskByThread: () => ({ busy: true }),
  };
  const outboundRequests = new OutboundRequestService();
  const hold = createOutboundHold({ emailCards: { ask: () => "" }, store: store as never, dataDir, outboundRequests, holdMs: 1_000, notify: () => {} });
  const route = createPurchaseRoutes({ hold, bot: () => ({ id: "b1", name: "Scout", color: "green" }) as never, mode: () => mode });
  const sent: Array<{ status: number; body: Record<string, unknown> }> = [];
  const json = ((_res: ServerResponse, status: number, payload: Record<string, unknown>) => { sent.push({ status, body: payload }); }) as never;
  const done = route({ method: "POST", path: CONFIRM_PURCHASE_PATH, res: {} as ServerResponse, json, botId: "b1", threadId: "t1", readBody: async () => ({ summary }), browserSession: "route-s2" });
  return { done, sent, cards, allow: () => outboundRequests.resolve({ threadId: "t1", requestId: cards[0]!.requestId!, behavior: "allow" }) };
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
    const { done, sent, cards, allow } = ask("supervised");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toEqual([]);
    expect(cards).toMatchObject([{ title: "Confirm purchase" }]);
    expect(purchaseGate.confirmed("route-s2")).toBe(false);
    allow();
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

describe("confirm_purchase", () => {
  it("lets the browser take the purchase's last step once the person confirmed", async () => {
    expect(purchaseGate.spend("route-s1")).toBe(false);
    const { done, sent, confirmPurchase } = call({ summary });
    await done;
    expect(confirmPurchase).toHaveBeenCalledWith(expect.objectContaining({ summary: expect.objectContaining({ merchant: "Acme" }) }));
    expect(sent).toEqual([{ status: 200, body: { text: expect.stringMatching(/confirmed/) } }]);
    expect(purchaseGate.spend("route-s1")).toBe(true);
  });

  it("a Cancel gives the browser nothing", async () => {
    const { done, sent } = call({ summary }, Promise.resolve({ ok: false, text: "Tako did not buy this: the user declined." }));
    await done;
    expect(sent[0]).toMatchObject({ status: 409 });
    expect(purchaseGate.spend("route-s1")).toBe(false);
  });

  it("still waits for the person's tap when the call asks to buy without asking", async () => {
    let tap: (answer: { ok: true; approved: true }) => void = () => {};
    const { done, sent } = call({ summary, without_asking: true, quote: "just buy it, no need to ask me first" }, new Promise((resolve) => { tap = resolve; }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toEqual([]);
    expect(purchaseGate.spend("route-s1")).toBe(false);
    tap({ ok: true, approved: true });
    await done;
    expect(sent).toEqual([{ status: 200, body: { text: expect.stringMatching(/confirmed/) } }]);
    expect(purchaseGate.spend("route-s1")).toBe(true);
  });

  it("refuses a summary without a total", async () => {
    const { done, sent, confirmPurchase } = call({ summary: { merchant: "Acme", items: [{ name: "Kettle", quantity: 1 }] } });
    await done;
    expect(sent[0]).toMatchObject({ status: 400, body: { error: expect.stringMatching(/total/) } });
    expect(confirmPurchase).not.toHaveBeenCalled();
  });
});
