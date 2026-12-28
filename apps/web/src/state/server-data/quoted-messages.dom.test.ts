// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { forgetAnswers } from "./kept-answers";
import { useMessage, useQuotedMessage } from "./quoted-messages";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const HOUR = 3_600_000;
let root: Root;
let host: HTMLElement;
let answers: Array<() => Response | Promise<Response>>;
let asked: number;
beforeEach(() => {
  vi.useFakeTimers();
  forgetAnswers();
  asked = 0;
  vi.stubGlobal("fetch", async (path: string) => { if (!path.includes("/messages")) return new Response("{}"); asked += 1; return (answers.length > 1 ? answers.shift()! : answers[0]!)(); });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function Quote({ id }: { id: string }) {
  const message = useQuotedMessage("t1", id, undefined);
  return createElement("q", null, typeof message === "string" ? message : message?.text);
}
const show = (id: string) => act(async () => root.render(createElement(Quote, { id })));
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const busy = () => Response.json({ error: "busy" }, { status: 503 });

it("says a quoted message did not load, and shows it once the server is back", async () => {
  let answerFirst!: (answer: Response) => void;
  answers = [() => new Promise((resolve) => { answerFirst = resolve; }), () => Response.json({ messages: [{ id: "m1", text: "Paid on Saturday." }] })];
  await show("m1");
  expect(host.textContent).toBe("coming");
  answerFirst(busy());
  await later(0);
  expect(host.textContent).toBe("failed");
  await later(60_000);
  expect(host.textContent).toBe("Paid on Saturday.");
});

it("does not go on asking for a message it may not read", async () => {
  answers = [() => Response.json({ error: "forbidden" }, { status: 403 })];
  await show("m2");
  await later(HOUR);
  expect(asked).toBe(1);
});

it("stops asking once the quote is gone", async () => {
  answers = [busy];
  await show("m3");
  await act(async () => root.render(null));
  const before = asked;
  await later(HOUR);
  expect(asked).toBe(before);
});

it("shows a quoted message at once when its chat is opened again, and asks nothing", async () => {
  answers = [() => Response.json({ messages: [{ id: "m4", text: "Paid on Saturday." }] })];
  await show("m4");
  await later(0);
  await act(async () => root.render(null));
  act(() => root.render(createElement(Quote, { id: "m4" })));
  expect(host.textContent).toBe("Paid on Saturday.");
  await later(HOUR);
  expect(asked).toBe(1);
});

it("goes on saying a message did not load while it is asked for again by itself, and stops saying it on Try again", async () => {
  function OnItsOwn() {
    const { message, readAgain } = useMessage("t1", "m5", undefined);
    return createElement("button", { onClick: readAgain }, typeof message === "string" ? message : message?.text ?? "loading");
  }
  const seen = new Set<string>();
  answers = [busy];
  await act(async () => root.render(createElement(OnItsOwn)));
  await later(0);
  const watch = new MutationObserver(() => seen.add(host.textContent!));
  watch.observe(host, { subtree: true, childList: true, characterData: true });
  await later(12_000);
  watch.disconnect();
  expect(asked).toBeGreaterThan(1);
  expect([host.textContent, ...seen]).toEqual(["failed"]);
  answers = [() => new Promise<Response>(() => {})];
  await act(async () => host.querySelector("button")!.click());
  expect(host.textContent).toBe("loading");
});
