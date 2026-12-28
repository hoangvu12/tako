import { describe, expect, it } from "vite-plus/test";

import type { PageAfter, PageChanges } from "./page-watch.ts";
import { answerOfStep, stepAnswer, type StepPage } from "./step-answer.ts";

const changes = (over: Partial<PageChanges> = {}): PageChanges => ({ appeared: [], gone: [], changed: [], controls: [], states: [], ...over });
const before = { url: "https://shop.test/cart", page: 1, text: "Cart\nEmpty", isAsBeforeLastStep: false };
const after = (over: Partial<PageAfter> = {}): PageAfter => ({ url: before.url, title: "Cart", page: 1, answered: true, isWaiting: false, loads: false, byStep: changes(), maybe: changes(), byItself: [], ...over });
const told = (page: Partial<PageAfter>, snapshot = "") => stepAnswer("agent_browser_click", before, { after: after(page), isLoading: false, waitedMs: 1_200 }, snapshot);

describe("what a bot reads after a step", () => {
  it("gives new buttons their numbers, the right one among several of the same name", () => {
    const snapshot = '- button "Save" [ref=e4]\n- button "Save" [ref=e19]\n- button "Check out" [ref=e18]';
    expect(told({ byStep: changes({ appeared: ["1 item"], controls: [{ role: "button", name: "Check out", place: 0, sameName: 1 }, { role: "button", name: "Save", place: 1, sameName: 2 }] }) }, snapshot))
      .toBe('Text that appeared on the page: "1 item".\nNew to act on, with refs that work now beside the earlier ones:\n- button "Check out" [ref=e18]\n- button "Save" [ref=e19]');
  });

  it("leaves a number out when the page has other buttons of that name by now", () => {
    expect(told({ byStep: changes({ controls: [{ role: "button", name: "Save", place: 0, sameName: 1 }] }) }, '- button "Save" [ref=e4]\n- button "Save" [ref=e19]'))
      .toMatch(/- button "Save"$/u);
  });

  it("tells what may have changed by itself apart from what the step did", () => {
    const answer = told({ answered: false, maybe: changes({ appeared: ["New mail"] }), byItself: ["12:00:05"] });
    expect(answer).toMatch(/^Nothing on the page answered this step within 1\.2 s, so it is not known whether it worked\./u);
    expect(answer).toContain('maybe by itself: Text that appeared on the page: "New mail".');
    expect(answer).toContain('Only what keeps changing by itself moved: "12:00:05".');
  });

  it("names another page without the secrets in its address, and says what a page loaded again shows", () => {
    expect(told({ page: 2, title: "Welcome", url: "https://app.test/callback?code=abc123&lang=en#access_token=fake" }))
      .toBe('The page is now https://app.test/callback?code=…&lang=en ("Welcome"). Refs from earlier snapshots do not apply to it; take a snapshot before acting on refs.');
    expect(told({ page: 2, text: "Cart\nOrder placed" })).toMatch(/^The page loaded again\..* Text that appeared on the page: "Order placed"\. Text that disappeared: "Empty"\.$/u);
  });

  it("keeps a long list short and says how much more there is", () => {
    const answer = told({ byStep: changes({ appeared: Array.from({ length: 50 }, (_, index) => `Row ${index}`) }) });
    expect(answer).toContain('"Row 19"');
    expect(answer).not.toContain('"Row 20"');
    expect(answer).toContain("and 30 more lines");
  });
});

describe("waiting for a step's answer", () => {
  const page = (answers: Array<PageAfter | null>, pending: () => string[] = () => []): StepPage & { looks: number[] } => {
    const looks: number[] = [];
    return { looks, after: async (waitMs) => { looks.push(waitMs); return answers.length > 1 ? answers.shift()! : answers[0]!; },
      pending: async () => pending().map((url) => ({ url, at: 0, isAnswered: false })), stopped: () => false, remainingMs: () => 60_000 };
  };

  it("looks on while the page loads what the step asked for, and stops when only the page's own polling is left", async () => {
    const loading = after({ answered: false, loads: true }), done = after({ byStep: changes({ appeared: ["Done"] }) });
    expect(await answerOfStep("agent_browser_click", page([loading, loading, done], () => ["https://shop.test/slow"]))).toEqual({ after: done, isLoading: false, waitedMs: 1_200 });
    const polled = page([after({ answered: false })], () => ["https://shop.test/poll"]);
    await answerOfStep("agent_browser_click", polled);
    expect(polled.looks).toHaveLength(2);
  });

  it("does not wait after a field was filled", async () => {
    const field = page([after({ answered: false })]);
    await answerOfStep("agent_browser_fill", field);
    expect(field.looks).toEqual([0]);
  });
});
