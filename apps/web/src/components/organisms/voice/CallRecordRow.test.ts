// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Message } from "@/state/store";
import type { CallTurn } from "../../../../../../packages/shared/voice-call";
import { publishMissedFrames } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { CallRecordRow } from "./CallRecordRow";

const at = 1_700_000_000_000;
const row = (call: Partial<NonNullable<Message["call"]>> = {}): Message => ({
  id: "row", role: "bot", kind: "call", at, text: "call with Pepper · 1:42",
  call: { callId: "c1", botId: "bot", client: "desktop", startedAt: at - 102_000, endedAt: at, seconds: 102, endReason: "hung-up", ...call },
}) as Message;
const SAID: CallTurn[] = [
  { id: "t1", who: "bot", text: "Morning! What do you need?", at },
  { id: "t2", who: "person", text: "Find out why the build was slow.", at: at + 1 },
];

let root: Root;
let host: HTMLDivElement;
let asked: string[];
let words: () => Response;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const text = () => host.textContent ?? "";
const button = (label: string) => [...host.querySelectorAll("button")].find((each) => (each.getAttribute("aria-label") ?? each.textContent?.trim()) === label);
const press = (label: string) => {
  const found = button(label);
  if (!found) throw new Error(`no "${label}" button in: ${text()}`);
  flushSync(() => found.click());
};
const draw = (message: Message) => flushSync(() => root.render(createElement(CallRecordRow, { message, botName: "Pepper", threadId: "thread-1" })));

beforeEach(() => {
  forgetAnswers();
  asked = [];
  words = () => json({ turns: SAID });
  vi.stubGlobal("fetch", async (path: string) => {
    asked.push(path);
    return words();
  });
  document.documentElement.dataset.reducedMotion = "true";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete document.documentElement.dataset.reducedMotion;
  vi.unstubAllGlobals();
});

describe("a finished call in the chat", () => {
  it("is one line with the call's name and length, and asks for nothing until it is opened", () => {
    draw(row());
    expect(text()).toBe("Call with Pepper· 1:42");
    expect(asked).toEqual([]);
  });

  it("carries the summary once the call has one", () => {
    draw(row({ title: "Slow tests found and rerun" }));
    expect(text()).toBe("Slow tests found and rerun· 1:42");
  });

  it("marks a result that the person did not hear to the end", async () => {
    words = () => json({ turns: [...SAID, { id: "result-r1", who: "bot", text: "Two tests waited for the network.", at: at + 2, notHeard: true }] });
    draw(row());
    press("Open the call: Call with Pepper");
    await vi.waitFor(() => expect(text()).toContain("Two tests waited for the network.Not heard to the end on the call"));
  });

  it("opens in place into what both sides said, read from the home computer, and closes back to the line", async () => {
    draw(row());
    press("Open the call: Call with Pepper");
    expect(asked).toEqual(["/api/voice/call/c1/words?threadId=thread-1"]);
    await vi.waitFor(() => expect(text()).toContain("Find out why the build was slow."));
    expect(text()).toContain("Morning! What do you need?");
    expect(text()).toContain("Call with Pepper· 1:42");
    press("Close");
    expect(text()).toBe("Call with Pepper· 1:42");
    press("Open the call: Call with Pepper");
    expect(text()).toContain("Morning! What do you need?");
    expect(asked).toHaveLength(1);
  });

  it("has the words at once after another chat was open in between, and asks nothing", async () => {
    draw(row());
    press("Open the call: Call with Pepper");
    await vi.waitFor(() => expect(text()).toContain("Morning! What do you need?"));
    flushSync(() => root.render(null));
    draw(row());
    press("Open the call: Call with Pepper");
    expect(text()).toContain("Morning! What do you need?");
    expect(asked).toHaveLength(1);
  });

  it("keeps the words on screen when reading them again after missed events fails", async () => {
    draw(row());
    press("Open the call: Call with Pepper");
    await vi.waitFor(() => expect(text()).toContain("Morning! What do you need?"));
    words = () => json({ error: "no" }, 500);
    publishMissedFrames();
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    await new Promise((done) => setTimeout(done, 20));
    expect(text()).toContain("Morning! What do you need?");
  });

  it("says so when nobody spoke", async () => {
    words = () => json({ turns: [] });
    draw(row({ seconds: 4 }));
    press("Open the call: Call with Pepper");
    await vi.waitFor(() => expect(text()).toContain("Nothing was said"));
  });

  it("says the words could not be read rather than that nothing was said, and reads them on a second try", async () => {
    words = () => json({ error: "no" }, 500);
    draw(row());
    press("Open the call: Call with Pepper");
    await vi.waitFor(() => expect(text()).toContain("Couldn't load what was said."));
    expect(text()).not.toContain("Nothing was said");
    words = () => json({ turns: SAID });
    press("Try again");
    await vi.waitFor(() => expect(text()).toContain("Morning! What do you need?"));
  });
});
