// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { optionsCardRow } from "./OptionsCardRow";

const INSTRUCTIONS = "Read the three supplier pages and list what got more expensive.";
const suggestion = (card: Partial<NonNullable<Message["card"]>> = {}): Message => ({
  id: "m1", at: 1, role: "bot", kind: "options",
  card: {
    title: "Schedule", subtitle: "", options: [], dismissed: true, requestId: "r1", tool: "schedule_routine",
    routineRequest: { version: 1, requestId: "r1", botId: "b1", threadId: "t1", createdAt: 1, suggested: true, operation: { action: "create", routine: {
      name: "Monday price check", instructions: INSTRUCTIONS, schedule: { type: "daily", time: "08:05", weekdays: [1] }, runOn: "here", durationMinutes: 30,
    } } },
    ...card,
  },
});

let host: HTMLDivElement, root: Root;
const request = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { headers: { "content-type": "application/json" } }));
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", request);
  request.mockClear();
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const show = (message: Message) => act(() => root.render(createElement("div", null, optionsCardRow({ message, transcript: [message], botId: "b1", botName: "Buyer", threadId: "t1" }))));
const button = (name: string) => [...host.querySelectorAll("button")].find((node) => node.textContent === name);

it("shows what a suggested routine does and when, and answers with Add and Dismiss", async () => {
  show(suggestion());
  for (const part of ["Suggested routine", "Monday price check", INSTRUCTIONS, "8:05"]) expect(host.textContent).toContain(part);
  for (const [name, behavior] of [["Dismiss", "deny"], ["Add", "allow"]] as const) {
    request.mockClear();
    await act(async () => { button(name)!.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.mock.calls[0]!;
    expect(url).toContain("/api/threads/t1/respond");
    expect(JSON.parse(String(init!.body))).toEqual({ requestId: "r1", behavior });
  }
});

it("leaves a bar once it is added or dismissed, which opens to what it does", () => {
  show(suggestion({ answered: "deny" }));
  expect(host.textContent).toBe("Suggested routineDismissed · Monday price check");
  show(suggestion({ answered: "unavailable" }));
  expect(host.textContent).toBe("Suggested routineAdded · Monday price check");
  show(suggestion({ answered: "allow" }));
  expect(host.textContent).toBe("Suggested routineAdded · Monday price check");
  act(() => host.querySelector("button")!.click());
  for (const part of [INSTRUCTIONS, "8:05"]) expect(host.textContent).toContain(part);
});

it("says why one that can no longer be added was not, with nothing left to press", () => {
  show(suggestion({ expired: true, held: "That one-time schedule is now in the past." }));
  expect(host.textContent).toContain("That one-time schedule is now in the past.");
  expect(button("Add")).toBeUndefined();
});
