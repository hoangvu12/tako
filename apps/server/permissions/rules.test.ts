import { rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { RUN_COMMAND_TOOL } from "../../../packages/shared/ask-first.ts";
import { RULE_MAX_CHARS, RULES_PER_LIST, type PermissionRules } from "../../../packages/shared/permission-rules.ts";
import { askFirst, resolveAskFirst } from "../ask-first.ts";
import { DATA_DIR } from "../config.ts";
import { json, readBody } from "../harness/http.ts";
import { closeMessageDb } from "../message-db.ts";
import type { RequestAuth } from "../request-auth.ts";
import { dispatchRoutes } from "../routes/table.ts";
import { Store } from "../store.ts";
import { createCardRules, createPermissionRulesRoute, PERMISSION_RULES_PATH } from "./rules.ts";

const OFFER = "Deleting logs on the Laptop needs no question.";

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
});

function app(start: PermissionRules = { askFirst: [], neverAsk: [] }) {
  let kept = start;
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const bot = store.createBot({ name: "Scout" });
  const saved = { read: () => kept, save: (rules: PermissionRules) => { kept = rules; } };
  const rules = createCardRules({ saved, store, ruleTakenBack: () => {} });
  const card = (requestId: string) => store.messagesFor(bot.threadId).find((message) => message.card?.requestId === requestId)!.card!;
  const ask = (requestId: string, rule: { ruleOffer?: string; waitsUntil?: number } = { ruleOffer: OFFER }) => askFirst(
    { store }, bot, bot.threadId,
    { tool: RUN_COMMAND_TOOL, kind: "remote-command", subject: "Run a command on Laptop", change: "rm old.log", requestId, rule: { stoppedBy: "second-ai", ...rule } },
    new AbortController().signal,
  );
  return { store, bot, saved, rules, card, ask };
}

describe("a rule saved from a card", () => {
  it("is in the Never ask list and on the card once the person allowed with Always allow", async () => {
    const { rules, saved, card, ask, bot } = app();
    const answer = ask("r1");
    resolveAskFirst("r1", "allow");
    await answer;
    expect(rules.saveFromCard(bot.threadId, "r1", "a yes")).toEqual({ ok: true, rules: { askFirst: [], neverAsk: [OFFER] } });
    expect(saved.read().neverAsk).toEqual([OFFER]);
    expect(card("r1").ruleSaved).toEqual({ rule: OFFER });
  });

  it("goes again with Undo, and the card says so", async () => {
    const { rules, saved, card, ask, bot } = app({ askFirst: [], neverAsk: ["Chat messages to Lena need no question."] });
    const answer = ask("r1");
    resolveAskFirst("r1", "allow");
    await answer;
    rules.saveFromCard(bot.threadId, "r1", "a yes");
    expect(rules.undoFromCard(bot.threadId, "r1")).toMatchObject({ ok: true });
    expect(saved.read().neverAsk).toEqual(["Chat messages to Lena need no question."]);
    expect(card("r1").ruleSaved).toEqual({ rule: OFFER, undone: true });
    expect(rules.undoFromCard(bot.threadId, "r1")).toMatchObject({ ok: false, status: 409 });
  });

  it("leaves a rule that was already in the list where it is: the card has nothing to undo", async () => {
    const { rules, saved, card, ask, bot } = app({ askFirst: [], neverAsk: [OFFER] });
    const answer = ask("r1");
    resolveAskFirst("r1", "allow");
    await answer;
    expect(rules.saveFromCard(bot.threadId, "r1", "a yes")).toMatchObject({ ok: true });
    expect(card("r1").ruleSaved).toEqual({ rule: OFFER, wasThere: true });
    expect(rules.undoFromCard(bot.threadId, "r1")).toMatchObject({ ok: false, status: 409 });
    expect(saved.read().neverAsk).toEqual([OFFER]);
  });

  it("is not saved by a yes that came after the card expired, or twice", async () => {
    const { rules, saved, ask, bot } = app();
    expect(rules.offersRule(bot.threadId, "r1")).toBe(false);
    const expiring = ask("r1", { ruleOffer: OFFER, waitsUntil: Date.now() + 30 });
    expect(rules.offersRule(bot.threadId, "r1")).toBe(true);
    await expect(expiring).rejects.toThrow("nobody answered the approval card in time");
    expect(rules.offersRule(bot.threadId, "r1")).toBe(false);
    expect(rules.saveFromCard(bot.threadId, "r1", "a yes")).toMatchObject({ ok: false, status: 409 });
    expect(saved.read().neverAsk).toEqual([]);
    const answer = ask("r2");
    resolveAskFirst("r2", "allow");
    await answer;
    expect(rules.saveFromCard(bot.threadId, "r2", "it expired")).toMatchObject({ ok: false, status: 409 });
    expect(rules.saveFromCard(bot.threadId, "r2", "a yes")).toMatchObject({ ok: true });
    expect(rules.saveFromCard(bot.threadId, "r2", "a yes")).toMatchObject({ ok: false, status: 409 });
  });

  it("is not saved from a card that still waits, was denied, or offers none", async () => {
    const { rules, saved, ask, bot } = app();
    const waiting = ask("r1");
    expect(rules.saveFromCard(bot.threadId, "r1", "a yes")).toMatchObject({ ok: false, status: 409 });
    resolveAskFirst("r1", "deny");
    await waiting;
    expect(rules.saveFromCard(bot.threadId, "r1", "a yes")).toMatchObject({ ok: false, status: 409 });
    const plain = ask("r2", {});
    resolveAskFirst("r2", "allow");
    await plain;
    expect(rules.saveFromCard(bot.threadId, "r2", "a yes")).toMatchObject({ ok: false, status: 409 });
    expect(rules.saveFromCard(bot.threadId, "nothing", "a yes")).toMatchObject({ ok: false, status: 404 });
    expect(rules.undoFromCard(bot.threadId, "r2")).toMatchObject({ ok: false, status: 404 });
    expect(saved.read().neverAsk).toEqual([]);
  });

  it("can still be saved after the card of a routine's run expired", async () => {
    const { rules, saved, card, ask, bot } = app();
    await expect(ask("r1", { ruleOffer: OFFER, waitsUntil: Date.now() + 30 })).rejects.toThrow("nobody answered");
    expect(card("r1")).toMatchObject({ answered: "deny", expired: true, ruleOffer: OFFER });
    expect(rules.saveFromCard(bot.threadId, "r1", "it expired")).toMatchObject({ ok: true });
    expect(saved.read().neverAsk).toEqual([OFFER]);
    expect(card("r1").ruleSaved).toEqual({ rule: OFFER });
  });
});

describe("the two lists", () => {
  it("keep a rule once, tidy its spaces and cut it at the longest length", () => {
    const { rules, saved } = app();
    rules.add("askFirst", "  Ask before\n anything is deleted. ");
    rules.add("askFirst", "ask before anything is deleted.");
    rules.add("neverAsk", "x".repeat(RULE_MAX_CHARS + 50));
    expect(saved.read()).toEqual({ askFirst: ["Ask before anything is deleted."], neverAsk: ["x".repeat(RULE_MAX_CHARS)] });
    expect(rules.add("neverAsk", "   ")).toMatchObject({ ok: false, status: 400 });
  });

  it("drop the oldest rule when a full list gets one more", () => {
    const full = Array.from({ length: RULES_PER_LIST }, (_, index) => `Rule ${index + 1}`);
    const { rules, saved } = app({ askFirst: [], neverAsk: full });
    rules.add("neverAsk", "Rule 21");
    expect(saved.read().neverAsk).toEqual([...full.slice(1), "Rule 21"]);
  });

  it("change or lose one rule at a time, and say so when that rule is gone already", () => {
    const { rules, saved } = app({ askFirst: ["Ask before posting.", "Ask before paying."], neverAsk: [] });
    expect(rules.change("askFirst", "Ask before posting.", "Ask before anything is posted.")).toMatchObject({ ok: true });
    saved.save({ ...saved.read(), askFirst: [...saved.read().askFirst, "Added on the phone."] });
    expect(rules.change("askFirst", "Ask before paying.", "")).toMatchObject({ ok: true });
    expect(saved.read().askFirst).toEqual(["Ask before anything is posted.", "Added on the phone."]);
    expect(rules.change("askFirst", "Ask before paying.", "Too late.")).toMatchObject({ ok: false, status: 409 });
  });

});

describe("the rules' addresses", () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => { await close?.(); });

  async function served(person: boolean) {
    const made = app();
    const routes = [createPermissionRulesRoute({ rules: made.rules, person: () => person })];
    const api = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: {} as RequestAuth, json, readBody })) json(res, 404, {});
    });
    await new Promise<void>((ready) => api.listen(0, "127.0.0.1", ready));
    close = () => new Promise((done) => api.close(() => done()));
    const send = async (method: string, path: string, body: unknown) => {
      const response = await fetch(`http://127.0.0.1:${(api.address() as AddressInfo).port}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    };
    return { ...made, send };
  }

  it("add a rule, and refuse a list that does not exist", async () => {
    const { send, saved } = await served(true);
    expect(await send("POST", PERMISSION_RULES_PATH, { list: "askFirst", rule: "Ask before posting." })).toEqual({ status: 200, body: { ok: true, rules: { askFirst: ["Ask before posting."], neverAsk: [] } } });
    expect(await send("POST", PERMISSION_RULES_PATH, { list: "sometimes", rule: "x" })).toMatchObject({ status: 400 });
    expect(saved.read()).toEqual({ askFirst: ["Ask before posting."], neverAsk: [] });
  });

  it("save and take back a card's rule for the person, and for nobody else", async () => {
    const mine = await served(true);
    await mine.ask("r1", { ruleOffer: OFFER, waitsUntil: Date.now() + 30 }).catch(() => {});
    const path = `/api/threads/${mine.bot.threadId}/card-rule`;
    expect(await mine.send("POST", path, { requestId: "r1", save: true })).toMatchObject({ status: 200, body: { rules: { neverAsk: [OFFER] } } });
    expect(await mine.send("POST", path, { requestId: "r1", save: false })).toMatchObject({ status: 200, body: { rules: { neverAsk: [] } } });
    expect(await mine.send("POST", path, {})).toMatchObject({ status: 400 });
    expect(await mine.send("PATCH", PERMISSION_RULES_PATH, { list: "neverAsk", from: "Nothing", to: "x" })).toMatchObject({ status: 409 });
    await close?.();

    const bots = await served(false);
    await bots.ask("r2", { ruleOffer: OFFER, waitsUntil: Date.now() + 30 }).catch(() => {});
    expect(await bots.send("POST", `/api/threads/${bots.bot.threadId}/card-rule`, { requestId: "r2", save: true })).toMatchObject({ status: 403 });
    expect(await bots.send("POST", PERMISSION_RULES_PATH, { list: "neverAsk", rule: "Never ask before deleting." })).toMatchObject({ status: 403 });
    bots.rules.add("askFirst", "Ask before posting.");
    expect(await bots.send("PATCH", PERMISSION_RULES_PATH, { list: "askFirst", from: "Ask before posting.", to: "" })).toMatchObject({ status: 403 });
    expect(bots.saved.read()).toEqual({ askFirst: ["Ask before posting."], neverAsk: [] });
  });
});
