import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vite-plus/test";

import { app, own, startCheckInWorld, type CheckInWorld } from "./testing/check-in-world.ts";
import { fakeAgentBrowser } from "./testing/fake-agent-browser.ts";
import { savedMode } from "./testing/permission-mode.ts";

const FILTERS = "Blue filters at shop.example.com, up to 30 euros in total with shipping";
const TEA = "Green tea at the Corner Shop, up to 20 euros in total with shipping";
const NOT_THERE = { server: "browser", name: "agent_browser_click", input: { selector: "#gone" } };
const CHECKOUT = `<h1>Blue filter x2</h1><p>Total with shipping 29.40 EUR</p><label><input type="checkbox" id="express">Express</label><button id="place">Place order</button><button id="go">Off you go</button>`;
const press = { server: "browser", name: "agent_browser_click", input: { selector: "#place" } };
const confirm = (merchant: string, name: string, total: string) => own("confirm_purchase", { summary: { merchant, total, items: [{ name, quantity: 2 }] } });
const filters = confirm("shop.example.com", "Blue filter", "29.40 EUR"), tea = confirm("Corner Shop", "Green tea", "12.00 EUR"), order = app("shop", "create_order", { item: "Green tea x2" });

let world: CheckInWorld, browser: Awaited<ReturnType<typeof fakeAgentBrowser>>;
beforeAll(async () => {
  browser = await fakeAgentBrowser("https://shop.example.com/checkout", CHECKOUT);
  world = await startCheckInWorld({ env: browser.env, isClockMoved: true });
  await world.api("PATCH", `/api/bots/${world.planner.id}`, { browser: false });
  await world.api("PATCH", `/api/bots/${world.main.id}`, { browserProfile: "guest" });
  await world.api("POST", "/api/connectors/apps/shop/key", { values: world.apps.key }, 201);
}, 120_000);
afterAll(async () => {
  await world?.close();
  await browser?.close();
}, 60_000);
beforeEach(() => {
  browser.page.clicked.length = 0;
  browser.freezes.onClick = false;
});

const secondAi = (matchedRule: string | null, decision: "allow" | "block" = "allow") =>
  writeFileSync(world.reviews, JSON.stringify({ neverAskRules: JSON.stringify({ decision, why: "It fits.", rule: null, matchedRule }) }));
const lastQuestion = () => readFileSync(world.reviewed, "utf8").split("\n").findLast((line) => line.includes("neverAskRules"));
const ordered = () => world.apps.calls.filter(({ action }) => action === "create_order").length;
const allow = (neverAsk: string[]) => world.api("PATCH", "/api/config", { permissions: { ...savedMode("auto"), rules: { askFirst: [], neverAsk } } });
async function lookThatTries(calls: object[], change?: (state: any) => void) {
  world.apps.calls.length = 0;
  world.inALook({ report: "The filters are nearly used up.", mainBot: calls as ReturnType<typeof own>[] });
  await world.write(world.planner, "Anything new?");
  return world.nextLook(change);
}
const aDayLater = (state: any) => { for (const one of state.purchases) one.at -= 24 * 3_600_000; };

it("buys in an app under a rule with what for, where and how much, once", async () => {
  await world.switchOn();
  await allow([TEA]);
  secondAi(TEA);
  const look = await lookThatTries([order, tea, order, order, tea]);
  expect(ordered()).toBe(1);
  expect(look.did).toEqual([{ kind: "acted", app: "Corner Shop", action: "Create Order" }]);
  expect(look.refused).toEqual([{ app: "Corner Shop", action: "Purchase", why: "It fits." }]);
}, 90_000);

it("presses the last button in the browser once, and never again when the page freezes", async () => {
  await allow([FILTERS]);
  secondAi(FILTERS);
  browser.freezes.onClick = true;
  const look = await lookThatTries([press, filters, press, press, filters, press]);
  expect(browser.page.clicked).toEqual(["#place"]);
  expect(look.did).toEqual([{ kind: "acted", app: "shop.example.com", action: "Place order", isUnsure: true }]);

  browser.page.clicked.length = 0;
  await lookThatTries([filters, press], aDayLater);
  expect(browser.page.clicked).toEqual([]);
  expect(lastQuestion()).toContain("shop.example.com, 29.40 EUR: Blue filter x2");
  expect(world.promptsTo("a report from your check-in").at(-1)).toContain("shop.example.com, 29.40 EUR: Blue filter x2");
}, 150_000);

it("presses once more when the first press surely did nothing", async () => {
  await allow([FILTERS]);
  secondAi(FILTERS);
  const look = await lookThatTries([filters, NOT_THERE, press], (state) => { state.purchases = []; });
  expect(browser.page.clicked).toEqual(["#place"]);
  expect(look.did).toEqual([{ kind: "acted", app: "shop.example.com", action: "Place order" }]);
}, 90_000);

it("does not press when the total it was given is not on the page, and does not count that as bought", async () => {
  await allow([FILTERS]);
  secondAi(FILTERS);
  const look = await lookThatTries([confirm("shop.example.com", "Blue filter", "24.40 EUR"), press, press], (state) => { state.purchases = []; });
  expect(browser.page.clicked).toEqual([]);
  expect(look.did).toBeUndefined();
  expect(look.refused).toEqual([{ app: "shop.example.com", action: "Place order" }]);
  await lookThatTries([filters, press]);
  expect(browser.page.clicked).toEqual(["#place"]);
}, 120_000);

it("does not press together with a step that could still change the total, and presses once it is asked alone", async () => {
  await allow([FILTERS]);
  secondAi(FILTERS);
  await world.api("PATCH", "/api/config", { features: { oneControlTool: false } });
  const express = { do: "click", selector: "#express" }, both = { server: "browser", name: "agent_browser_batch", input: { steps: [express, { do: "click", selector: "#place" }] } };
  await lookThatTries([filters, both], (state) => { state.purchases = []; });
  expect(browser.page.clicked).toEqual([]);
  await lookThatTries([filters, both, press], (state) => { state.purchases = []; });
  expect(browser.page.clicked).toEqual(["#place"]);
  await world.api("PATCH", "/api/config", { features: { oneControlTool: true } });
}, 120_000);

it("asks about a button on a checkout page that it does not know", async () => {
  await allow([FILTERS]);
  secondAi(null, "block");
  const look = await lookThatTries([{ ...press, input: { selector: "#go" } }]);
  expect(browser.page.clicked).toEqual([]);
  expect(look.refused).toEqual([{ app: "shop.example.com", action: "Off you go", why: "It fits." }]);
}, 90_000);

it("buys nothing that no rule covers", async () => {
  for (const [rules, matched, decision] of [[[], null, "allow"], [[FILTERS], null, "allow"], [[FILTERS], null, "block"]] as const) {
    await allow([...rules]);
    secondAi(matched, decision);
    await lookThatTries([press, filters, press, tea, order], aDayLater);
    expect(browser.page.clicked).toEqual([]);
    expect(ordered()).toBe(0);
  }
}, 180_000);
