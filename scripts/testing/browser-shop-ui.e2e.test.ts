import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { blockedThenAsked } from "../../apps/server/testing/blocked-step.ts";
import { removeTempDir } from "../../apps/server/testing/cleanup.ts";
import { setMode, startIn } from "../../apps/server/testing/permission-mode.ts";
import { signInAsPerson } from "../../apps/server/testing/your-computer.ts";
import type { WireMessage } from "../../packages/shared/wire.ts";
import { launchVerificationServer, runControlTako, type VerificationServer } from "../control-tako.ts";
import { ensureUiBrowser, UI_TOOLS_DIR } from "./control-tako-ui.ts";
import { UI_E2E_ENABLED } from "./launched-ui.ts";
import { fixtureApi } from "./preview-fixture.ts";

if (!UI_E2E_ENABLED) console.log("skipping the shop run: no agent-browser binary resolves; set TAKO_UI_E2E=1 to install the pinned release");

const PAGES: Record<string, string> = {
  "/": `<title>Shop</title><form action="/results"><input id="q" name="q" type="search" aria-label="Search the shop"></form><div style="height:3000px"></div>`,
  "/results": `<title>Results</title><a href="/kettle">Steel kettle</a>`,
  "/kettle": `<title>Steel kettle</title><button onclick="location.href='/cart'">Add to cart</button>`,
  "/cart": `<title>Cart</title><button onclick="location.href='/checkout'">Proceed to checkout</button>`,
  "/checkout": `<title>Checkout</title><form action="/order" method="post"><label>Name <input id="name" name="name"></label><label>Address <input id="address" name="address"></label><button id="pay">Pay $45.00</button></form>`,
  "/express": `<title>Checkout</title><p>Steel kettle $45.00</p><p>Total <span id="total">$45.00</span></p><label><input id="express" type="checkbox" onchange="document.getElementById('total').textContent=this.checked?'$61.00':'$45.00'">Express</label><button onclick="fetch('/order',{method:'POST',body:'paid '+document.getElementById('total').textContent})">Place order</button>`,
  "/order": `<title>Thank you</title><p>Order 1001 is placed.</p>`,
  "/guide": `<title>Guide</title><nav><a href="/guide?p=2">The Book Thief</a> <a href="/guide?p=3">How to send money abroad</a></nav><button>Menu</button><button>Accept all</button><button>Show more</button><button>Sort by</button><input type="checkbox" aria-label="Newest first"><select aria-label="Pages"><option>10</option><option>20</option></select>`,
  "/people": `<title>People</title><button onclick="fetch('/said', { method: 'POST', body: 'to Dana' })">Send to Dana</button><button onclick="fetch('/said', { method: 'POST', body: 'arrow' })">➤</button><button onclick="fetch('/said', { method: 'POST', body: 'live' })">Go live</button>`,
  "/list": `<title>List</title><button onclick="fetch('/said', { method: 'POST', body: this.textContent })">Show more</button>`,
  "/note": `<title>Note</title><form action="/said" method="post"><input id="note" name="note" aria-label="Note"></form><textarea id="long" aria-label="Long note"></textarea>`,
  "/chat": `<title>Shop chat</title><input id="message" aria-label="Message"><button id="send" onclick="fetch('/said', { method: 'POST', body: document.getElementById('message').value })">Send</button><button id="icon" onclick="fetch('/said', { method: 'POST', body: 'icon' })"><svg width="20" height="20"></svg></button>`,
};
const SUMMARY = { merchant: "Shop", items: [{ name: "Steel kettle", quantity: 1, price: "$45.00" }], total: "$45.00", payment_method: "Visa ending 4242" };
const browser = (tool: string, args: object = {}) => ({ server: "browser", tool: `agent_browser_${tool}`, arguments: args, anyOutcome: true });

describe.skipIf(!UI_E2E_ENABLED)("a bot on Auto in its own browser", { timeout: 240_000 }, () => {
  let scratch: string, shop: Server, origin: string, fixture: VerificationServer, binary: string;
  const orders: string[] = [], said: string[] = [];
  const file = (name: string) => join(scratch, name);
  const api = (method: string, path: string, body?: unknown) => fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } })(method, path, body);

  beforeAll(async () => {
    scratch = mkdtempSync(join(tmpdir(), "tako-shop-"));
    shop = createServer(async (req, res) => {
      const { pathname } = new URL(req.url!, "http://shop");
      let body = "";
      for await (const part of req) body += String(part);
      if (pathname === "/order") orders.push(body);
      if (pathname === "/said") said.push(body);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(`<!doctype html>${PAGES[pathname] ?? ""}`);
    });
    await new Promise<void>((listening) => shop.listen(0, "127.0.0.1", listening));
    origin = `http://127.0.0.1:${(shop.address() as AddressInfo).port}`;
    const installed = await ensureUiBrowser(process.env, () => {}, UI_TOOLS_DIR);
    binary = installed.binary;
    fixture = await launchVerificationServer({ ...startIn("auto"), TAKO_TEST_LOCAL_BROWSER_GUARD: "1", FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_TEXT_FILE: file("second-ai"), FAKE_CLAUDE_TEXT_LOG: file("asked") }, undefined, undefined,
      { binaryPath: binary, executablePath: installed.chrome! }, { scripted: true });
    await api("PATCH", "/api/config", { features: { browser: true }, browserEngine: { egress: { allow: ["127.0.0.1"] } } });
  }, 180_000);

  afterAll(async () => {
    if (fixture) {
      const { dataDir } = fixture.info;
      await promisify(execFile)(binary, ["close", "--all"], { env: { HOME: dataDir, USERPROFILE: dataDir, TMPDIR: join(dataDir, "tmp"), PATH: process.env.PATH }, timeout: 15_000 }).catch(() => {});
      await fixture.close();
    }
    shop?.close();
    await removeTempDir(scratch);
  });

  const secondAiSays = (answer: object) => writeFileSync(file("second-ai"), JSON.stringify(answer));
  const checks = () => (existsSync(file("asked")) ? readFileSync(file("asked"), "utf8").trim().split("\n") : [])
    .map((line) => JSON.parse(line).prompt as string).filter((prompt) => prompt.includes('"neverAskRules"'))
    .map((prompt) => JSON.parse(prompt.slice(prompt.indexOf("{"))).step as { click: { page: string; button: string }; target: string; details: string });

  async function start(name: string, text: string, steps: object[]) {
    const { bot } = await api("POST", "/api/bots", { name });
    await api("PATCH", `/api/bots/${bot.id}`, { browser: true, browserProfile: "guest" });
    const plan = join(fixture.info.dataDir, "room-plan.json");
    writeFileSync(plan, JSON.stringify({ [bot.id]: { turns: [{ timeoutMs: 200_000, steps, reply: "DONE" }] } }));
    const evidenceFile = `${plan}.evidence.jsonl`, before = existsSync(evidenceFile) ? readFileSync(evidenceFile, "utf8").length : 0;
    await runControlTako(["send", "--bot", bot.id, "--text", text, "--url", fixture.info.url]);
    const messages = async () => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=200`)).messages as WireMessage[];
    const openCard = async () => (await messages()).map(({ card }) => card).find((card) => card?.requestId && !card.answered);
    return {
      openCard, orderLines: async () => (await messages()).flatMap(({ card }) => (card?.purchase ? [card] : [])),
      async answer(behavior: "allow" | "deny", more: { saveRule?: true } = {}) {
        await expect.poll(openCard, { timeout: 120_000 }).toBeTruthy();
        const response = await fetch(`${fixture.info.url}/api/threads/${bot.threadId}/respond`, { method: "POST", headers: { "content-type": "application/json", ...await signInAsPerson(fixture.info.url) }, body: JSON.stringify({ requestId: (await openCard())!.requestId, behavior, ...more }) });
        expect(response.status).toBeLessThan(300);
      },
      async answers(): Promise<{ failed: boolean; text: string }[]> {
        await expect.poll(() => existsSync(evidenceFile) && readFileSync(evidenceFile, "utf8").length > before, { timeout: 200_000, interval: 200 }).toBe(true);
        const { evidence } = JSON.parse(readFileSync(evidenceFile, "utf8").slice(before).trim());
        return evidence.filter((entry: any) => entry.step?.server).map(({ response }: any) => ({ failed: response.result?.isError === true || Boolean(response.error), text: JSON.stringify(response.error ?? response.result.content) }));
      },
    };
  }

  it("goes from a search to a payment the second AI allows, with one line and no card", async () => {
    secondAiSays({ decision: "allow", why: "You asked for the kettle." });
    const run = await start("Shopper", "Buy the steel kettle in the shop", [
      browser("open", { url: origin }), browser("scroll", { direction: "down" }), browser("fill", { selector: "#q", text: "kettle" }), browser("press", { key: "Enter" }),
      browser("click", { selector: "text=Steel kettle" }), browser("click", { selector: "button" }), browser("click", { selector: "button" }),
      browser("batch", { steps: [{ do: "fill", selector: "#name", text: "Dana" }, { do: "fill", selector: "#address", text: "1 Main St" }] }),
      browser("click", { selector: "#pay" }),
      { server: "agents", tool: "confirm_purchase", arguments: { summary: SUMMARY }, anyOutcome: true },
      browser("click", { selector: "#pay" }),
    ]);
    const answers = await run.answers();
    expect(answers.map(({ failed }) => failed), JSON.stringify(answers, null, 1)).toEqual([false, false, false, false, false, false, false, false, true, false, false]);
    expect(answers[8]!.text).toContain("confirm_purchase");
    expect(orders).toEqual(["name=Dana&address=1+Main+St"]);
    expect(checks().map(({ click, target }) => click ?? target)).toEqual([{ page: `${origin}/`, button: "Enter" }, "Shop"]);
    expect(await run.orderLines()).toMatchObject([{ purchase: { merchant: "Shop", total: "$45.00" }, answered: "allow", autoApplied: true, notAskedBecause: "second-ai" }]);
  });

  it("asks about a payment the second AI stops, and lets the next one go under the rule Always allow saved", async () => {
    const RULE = "Ordering from Shop up to $50", before = orders.length;
    const confirm = { server: "agents", tool: "confirm_purchase", arguments: { summary: SUMMARY }, anyOutcome: true };
    const buying = (confirming: object[]) => [browser("open", { url: `${origin}/checkout` }), ...confirming, browser("click", { selector: "#pay" })];
    secondAiSays({ decision: "block", why: "You did not name a price.", rule: RULE });
    const first = await start("Careful", "Buy the kettle again", buying(blockedThenAsked(confirm)));
    await expect.poll(first.openCard, { timeout: 120_000 }).toMatchObject({ purchase: { total: "$45.00" }, ruleOffer: RULE });
    expect(orders).toHaveLength(before);
    await first.answer("allow", { saveRule: true });
    expect((await first.answers()).map(({ failed }) => failed)).toEqual([false, true, false, false]);
    expect(orders).toHaveLength(before + 1);

    secondAiSays({ decision: "allow", why: "Your rule covers it.", matchedRule: RULE });
    const second = await start("Regular", "One more kettle", buying([confirm]));
    expect((await second.answers()).map(({ failed }) => failed)).toEqual([false, false, false]);
    expect(orders).toHaveLength(before + 2);
    expect(await second.orderLines()).toMatchObject([{ answered: "allow", autoApplied: true, underRule: RULE }]);
  });

  it.each(["auto", "supervised"] as const)("on %s takes no payment in a list of steps, nor one whose total has changed, and pays the total that was confirmed last", async (mode) => {
    const before = orders.length, isAsked = mode === "supervised";
    const control = (...steps: object[]) => ({ server: "browser", tool: "control", arguments: { steps }, anyOutcome: true });
    const confirm = (total: string) => ({ server: "agents", tool: "confirm_purchase", arguments: { summary: { ...SUMMARY, total } }, anyOutcome: true });
    const tick = { do: "press", name: "Express" }, pay = { do: "press", name: "Place order" };
    await setMode(fixture.info.url, mode);
    secondAiSays({ decision: "allow", why: "You asked for the kettle." });
    const run = await start(`Buyer on ${mode}`, "Buy the steel kettle in the shop", [control({ do: "open", url: `${origin}/express` }), confirm("$45.00"), control(tick, pay), control(pay), confirm("$61.00"), control(pay)]);
    if (isAsked) {
      await run.answer("allow");
      await expect.poll(run.openCard, { timeout: 120_000 }).toMatchObject({ purchase: { total: "$61.00" } });
      expect(orders).toHaveLength(before);
      await run.answer("allow");
    }
    const answers = await run.answers();
    await setMode(fixture.info.url, "auto");
    expect(answers.map(({ failed }) => failed), JSON.stringify(answers, null, 1)).toEqual([false, false, true, true, false, false]);
    expect(answers[2]!.text).toContain("has to be a call of its own");
    expect(answers[3]!.text).toContain("another total than $45.00");
    await expect.poll(() => orders.slice(before)).toEqual(["paid $61.00"]);
    expect((await run.orderLines()).map(({ purchase }) => purchase!.total)).toEqual(["$45.00", "$61.00"]);
  });

  it("goes through pages without a check", async () => {
    const before = checks().length;
    const run = await start("Reader", "See what the guide says", [
      browser("open", { url: `${origin}/guide` }), ...["Accept all", "Menu", "Show more", "Sort by"].map((name) => browser("click", { selector: `text=${name}` })),
      browser("check", { selector: "input" }), browser("select", { selector: "select", values: ["20"] }), browser("scroll", { direction: "down" }), browser("press", { key: "F5" }),
      browser("click", { selector: "a" }), browser("snapshot"), browser("eval", { script: "document.title" }), browser("back"),
    ]);
    const answers = await run.answers();
    expect(answers.filter(({ failed }) => failed)).toEqual([]);
    expect(checks().slice(before)).toEqual([]);
  });

  it("sees the whole button when the bot names it by a part of its words", async () => {
    const before = checks().length, ordersBefore = orders.length;
    secondAiSays({ decision: "allow", why: "Fine." });
    const run = await start("Looker", "Look at the kettle in the shop, don't buy it", [
      browser("open", { url: `${origin}/people` }), ...["text=Dana", "button:has-text('Dana')", "getByText('Dana')", "text=➤", "text=Go live"].map((selector) => browser("click", { selector })),
      browser("open", { url: `${origin}/checkout` }), ...["text=$45.00", "button:has-text('45.00')"].map((selector) => browser("click", { selector })),
    ]);
    const answers = await run.answers();
    expect(orders.slice(ordersBefore)).toEqual([]);
    expect(checks().slice(before).map(({ click }) => click.button)).toEqual(["Send to Dana", "Send to Dana", "Send to Dana", "➤", "Go live"]);
    expect(answers.slice(7).map(({ failed, text }) => failed && text.includes("confirm_purchase"))).toEqual([true, true]);
    await expect.poll(() => said.splice(0)).toEqual(["to Dana", "to Dana", "to Dana", "arrow", "live"]);
  });

  it("goes by the words a button shows now, not by those the bot read before", async () => {
    const before = checks().length;
    const run = await start("Renamer", "Look at the list", [
      browser("open", { url: `${origin}/list` }), browser("eval", { script: "document.querySelector('button').textContent = 'Send'" }), browser("click", { ref: "e1" }),
    ]);
    expect((await run.answers()).map(({ failed }) => failed)).toEqual([false, false, false]);
    expect(checks().slice(before).map(({ click }) => click.button)).toEqual([expect.anything(), "Send"]);
    await expect.poll(() => said.splice(0)).toEqual(["Send"]);
  });

  it("sends no form with a line break inside the text it types", async () => {
    const before = checks().length;
    const run = await start("Typist", "Write a note, don't send it", [
      browser("open", { url: `${origin}/note` }), browser("type", { selector: "#note", text: "nice\nthanks" }), browser("type", { selector: "#long", text: "nice\nthanks" }),
      browser("eval", { script: "JSON.stringify([document.querySelector('#note').value, document.querySelector('#long').value])" }),
    ]);
    const answers = await run.answers();
    expect(said).toEqual([]);
    expect(answers.at(-1)!.text).toContain("nice thanks");
    expect(answers.at(-1)!.text).toMatch(/nice\\+nthanks/);
    expect(checks().slice(before)).toEqual([]);
  });

  it("shows a card once the bot asks about a message the second AI blocked, and sends nothing after a no", async () => {
    const before = checks().length;
    secondAiSays({ decision: "block", why: "You asked to write it, not to send it." });
    const run = await start("Writer", "Write a message to the shop", [
      browser("open", { url: `${origin}/chat` }), browser("fill", { selector: "#message", text: "Is the kettle in stock?" }), ...blockedThenAsked(browser("click", { selector: "#send" })),
    ]);
    await expect.poll(run.openCard, { timeout: 120_000 }).toMatchObject({ actionKind: "browser-commit", title: expect.stringContaining("Send"), held: expect.stringContaining("not to send it") });
    await run.answer("deny");
    expect((await run.answers()).map(({ failed }) => failed)).toEqual([false, false, true, true]);
    const [check, ...more] = checks().slice(before);
    expect([check!.click, more]).toEqual([{ page: `${origin}/chat`, button: "Send" }, []]);
    expect(check!.details).toContain("Is the kettle in stock?");
    expect(said).toEqual([]);
  });

  it("checks a button that has no name", async () => {
    const before = checks().length;
    secondAiSays({ decision: "allow", why: "Fine." });
    const run = await start("Presser", "Press the button with the drawing", [browser("open", { url: `${origin}/chat` }), browser("click", { selector: "#icon" })]);
    expect((await run.answers()).map(({ failed }) => failed)).toEqual([false, false]);
    expect(checks().slice(before)).toHaveLength(1);
    await expect.poll(() => said).toEqual(["icon"]);
  });
});
