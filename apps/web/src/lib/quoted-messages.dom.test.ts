// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { useQuotedMessage } from "./quoted-messages";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const HOUR = 3_600_000;
let root: Root;
let host: HTMLElement;
let answers: Array<() => Response>;
let asked: number;
beforeEach(() => {
  vi.useFakeTimers();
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
  return createElement("q", null, message?.text ?? "");
}
const show = (id: string) => act(async () => root.render(createElement(Quote, { id })));
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const busy = () => Response.json({ error: "busy" }, { status: 503 });

it("shows the quoted message once the server is back", async () => {
  answers = [busy, () => Response.json({ messages: [{ id: "m1", text: "Paid on Saturday." }] })];
  await show("m1");
  expect(host.textContent).toBe("");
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
