// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { Success } from "./Success";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bot = (name: string, hidden = false) => ({ id: name, threadId: name, name, color: "green", messages: [], hidden });
let root: Root | null, asked: string[], answer: () => Promise<Response>, goOn: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  vi.useFakeTimers();
  setLocale("en");
  forgetAnswers();
  [root, asked, goOn] = [null, [], vi.fn<() => void>()];
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => { asked.push(String(input)); return answer(); });
});
afterEach(async () => { await close(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function link(name: string) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(createElement(Success, { name, onDone: goOn })));
}
async function close() {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
}
const text = () => document.body.textContent ?? "";

it("greets with the bots of the computer just linked, never with those of the one linked before", async () => {
  answer = async () => Response.json({ bots: [bot("Olive"), bot("Sage"), bot("Gone", true)] });
  await link("Desk");
  await pass(100);
  expect(text()).toContain("2 bots");
  await close();
  await pass(1_000);

  let arrive = () => {};
  answer = () => new Promise((done) => { arrive = () => done(Response.json({ bots: [bot("Remy"), bot("Basil"), bot("Moss")] })); });
  await link("Laptop");
  expect(text()).toContain("Laptop");
  expect(text()).not.toContain("2 bots");
  arrive();
  await pass(100);
  expect(text()).toContain("3 bots");
  expect(asked).toHaveLength(2);
});

it.each([["does not answer", () => new Promise<Response>(() => {}), 3_100], ["refuses", async () => Response.json({ error: "no" }, { status: 500 }), 1_800]])("goes on to the chats when the computer %s", async (_, reply, stillGreetingAt) => {
  answer = reply;
  await link("Desk");
  await pass(stillGreetingAt);
  expect(goOn).not.toHaveBeenCalled();
  await pass(400);
  expect(goOn).toHaveBeenCalledOnce();
});
