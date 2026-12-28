import { describe, expect, it } from "vite-plus/test";

import { LAST_STEP_DID_NOTHING, NOT_KNOWN } from "../browser/step-answer.ts";
import { createBrowserLoops, SAME_STEP_LIMIT, terminalKind, type BrowserStop } from "./browser-loops.ts";

const text = (value: string, isError = false) => ({ ...(isError ? { isError } : {}), content: [{ type: "text", text: value }] });
const UNKNOWN = text(`Clicked e12. Nothing on the page answered this step within 1.2 s, ${NOT_KNOWN}`);
const AFTER_NOTHING = text(`${UNKNOWN.content[0]!.text} ${LAST_STEP_DID_NOTHING}`);

function harness() {
  const stops: BrowserStop[] = [];
  const loops = createBrowserLoops({ stop: (stop) => stops.push(stop) });
  return { stops, loops, open: (url: string) => loops.answer("t1", "agent_browser_open", { url }, text(`Opened ${url}`)) };
}

describe("browser loop breaker", () => {
  it("stops the run once the same step is known to have done nothing three times, and names the site", () => {
    const h = harness();
    h.open("https://shop.example.com/cart");
    const press = (answer: typeof UNKNOWN) => h.loops.answer("t1", "agent_browser_click", { ref: "e12" }, answer);
    expect(press(UNKNOWN)).toBe(UNKNOWN);
    for (let i = 1; i < SAME_STEP_LIMIT; i += 1) expect(press(AFTER_NOTHING)).toBe(AFTER_NOTHING);
    expect(press(AFTER_NOTHING).isError).toBe(true);
    expect(h.stops).toEqual([{ threadId: "t1", blocker: { kind: "loop", site: "shop.example.com" }, cause: "the same browser step did nothing 3 times on shop.example.com" }]);
  });

  it("never counts a step of which it is not known whether it worked", () => {
    const h = harness();
    for (let i = 0; i < 10; i += 1) h.loops.answer("t1", "agent_browser_click", { ref: "e12" }, UNKNOWN);
    expect(h.stops).toEqual([]);
  });

  it("starts the count again when the step changes or the page changes, and not when a snapshot reads in between", () => {
    const h = harness();
    const press = (ref: string, answer: ReturnType<typeof text>) => h.loops.answer("t1", "agent_browser_click", { ref }, answer);
    for (const answer of [UNKNOWN, AFTER_NOTHING, AFTER_NOTHING]) press("e1", answer);
    for (const answer of [AFTER_NOTHING, AFTER_NOTHING, AFTER_NOTHING, text("Text that appeared on the page: Added."), UNKNOWN, AFTER_NOTHING]) press("e2", answer);
    h.loops.answer("t1", "agent_browser_snapshot", {}, text("- button e2"));
    press("e2", AFTER_NOTHING);
    expect(h.stops).toEqual([]);
    press("e2", AFTER_NOTHING);
    expect(h.stops).toHaveLength(1);
  });

  it("tells the bot a refused sign-in is final, then stops it the moment it acts on that site again", () => {
    const h = harness();
    h.open("https://bank.example.com/login");
    const told = h.loops.answer("t1", "agent_browser_click", { ref: "e3" }, text("Text that appeared on the page: Incorrect password. Try again."));
    expect(told.content?.at(-1)?.text).toContain("on bank.example.com, the sign-in details were refused. That is final");
    expect(h.stops).toEqual([]);
    h.loops.answer("t1", "agent_browser_fill", { ref: "e1", text: "other" }, text("Filled e1."));
    expect(h.stops).toEqual([expect.objectContaining({ blocker: { kind: "credentials", site: "bank.example.com" } })]);
  });

  it("stops a return to a site that blocks automated visitors, and forgets it all at the turn's end", () => {
    const h = harness();
    h.open("https://tickets.example.com");
    h.loops.answer("t1", "agent_browser_snapshot", {}, text("Access denied. You have been blocked."));
    h.loops.settle("t1");
    h.open("https://tickets.example.com");
    expect(h.stops).toEqual([]);
    h.loops.answer("t1", "agent_browser_snapshot", {}, text("Access denied."));
    h.open("https://tickets.example.com/again");
    expect(h.stops).toEqual([expect.objectContaining({ blocker: { kind: "blocked", site: "tickets.example.com" } })]);
  });

  it("reads block words only on a short page", () => {
    expect(terminalKind("Access denied")).toBe("blocked");
    expect(terminalKind(`${"An article about how access denied errors work. ".repeat(100)}`)).toBeNull();
    expect(terminalKind("Your card was declined.")).toBe("credit");
  });
});

describe("a site that says to slow down", () => {
  it("tells the bot once per site to pause its checklist, and never stops the run for it", () => {
    const h = harness();
    h.open("https://x.com/messages");
    const limited = text("Clicked e40. Text that appeared on the page: You are sending messages too fast. Try again later.");
    const first = h.loops.answer("t1", "agent_browser_click", { ref: "e40" }, limited);
    expect(first.content?.at(-1)?.text).toContain("call checklist pause");
    expect(first.isError).toBeUndefined();
    expect(h.loops.answer("t1", "agent_browser_click", { ref: "e41" }, limited)).toBe(limited);
    expect(h.stops).toEqual([]);
  });

  it("does not read a long page that merely mentions a rate limit as one", () => {
    const h = harness();
    const article = text(`Opened https://blog.example.com/post. ${"How API rate limits work and why you should slow down. ".repeat(100)}`);
    expect(h.loops.answer("t1", "agent_browser_open", { url: "https://blog.example.com/post" }, article)).toBe(article);
  });
});
