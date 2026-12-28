// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { StoreProvider, type Bot, type Message } from "@/state/store";
import { OpenApproval } from "./OpenApproval";
import { optionsCardRow } from "./OptionsCardRow";

let root: Root;
let answers: Array<{ path: string; body: unknown }>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  answers = [];
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    if (init?.method !== "POST") return new Promise(() => {});
    answers.push({ path, body: JSON.parse(String(init.body)) });
    return Promise.resolve(Response.json({ ok: true }));
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const bots = ["Old One", "Old Two"].map((name) => ({ what: "bots" as const, name, title: "Delete a bot", text: `bot: ${name}` }));
const code = Array.from({ length: 9 }, (_, line) => `step(${line + 1});`).join("\n");
const pepper = { id: "b1", name: "Pepper", color: "green" } as Bot;
const page = () => document.body.textContent!;
const press = (words: string) => act(async () => {
  [...document.body.querySelectorAll("button")].find((node) => node.textContent!.includes(words))!.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

function draw(extra: Partial<NonNullable<Message["card"]>>) {
  const message: Message = {
    id: "m1", at: 1, role: "bot", kind: "options",
    card: { title: "Delete 2 bots?", subtitle: "", options: ["Delete 2 bots", "Deny"], waits: true, requestId: "r1", tool: "script_list", scriptList: { items: bots }, script: { title: "Tidy up the bots", steps: ["Find the old ones"], code }, ...extra },
  };
  act(() => root.render(createElement(StoreProvider, null,
    message.card!.answered
      ? optionsCardRow({ message, transcript: [message], botId: "b1", botName: "Pepper", threadId: "t1", asker: pepper })
      : createElement(OpenApproval, { message, threadId: "t1", bot: pepper, name: "Pepper" }))));
}

it("asks with Tako's own count on the button and sends the yes", async () => {
  draw({});
  expect(page()).toContain("Delete 2 bots?");
  expect(page()).toContain("Old Two");
  await press("Delete 2 bots");
  expect(answers).toEqual([{ path: "/api/threads/t1/respond", body: expect.objectContaining({ requestId: "r1", behavior: "allow" }) }]);
});

it("puts a bot's facts under one row that opens to them", async () => {
  const facts = ["Waters the ferns", "Likes the window seat", "Orders soil", "Keeps a list", "Sings"].map((name) => ({ what: "facts" as const, name, title: "Remove a fact", text: name, bot: { id: "moss", name: "Moss" } }));
  draw({ scriptList: { items: facts } });
  expect(page()).toContain("Moss5 facts");
  expect(page()).not.toContain("Waters the ferns");
  await press("Moss");
  expect(page()).toContain("Orders soil2 more");
  await press("2 more");
  expect(page()).toContain("Sings");
});

it("shows the bot's own words as the bot's", () => {
  draw({});
  expect(page()).toContain("What Pepper says it doesTidy up the bots1Find the old ones");
});

it("opens the script folded, then whole", async () => {
  draw({});
  expect(page()).not.toContain("step(1)");
  await press("View the script9 lines");
  expect(page()).toContain("step(6);");
  expect(page()).not.toContain("step(7);");
  await press("3 more lines");
  expect(page()).toContain("step(9);");
});

it("asks for a script without a count, and shows the call it starts with", async () => {
  draw({ title: "Workshop PC", options: ["Allow for this script", "Deny"], waits: undefined, tool: "run_command", scriptList: undefined, script: { title: "Look at the PC", code, first: "uname -a" } });
  expect(page()).toContain("Let Pepper's script run commands on Workshop PC?");
  expect([...document.body.querySelectorAll("button")].map((node) => node.textContent)).toEqual(expect.arrayContaining(["Allow for this script", "Deny"]));
  await press("View the script");
  expect(page()).toContain("Starts withuname -a");
});

it("leaves a bar that opens to what became of each after the yes", async () => {
  draw({ answered: "allow", scriptList: { items: bots.map((item) => ({ ...item, state: "done" as const })) } });
  expect(page()).toBe("Pepper's scriptDeleted 2 bots");
  await press("Pepper's script");
  expect(page()).toContain("Old One");
});

it("says what did not happen, and why", () => {
  draw({ answered: "allow", scriptList: { items: [{ ...bots[0]!, state: "done" }, { ...bots[1]!, state: "failed", error: "It is working." }] } });
  expect(page()).toContain("Deleted 1 bot · 1 not done");
  expect(page()).toContain("Old TwoIt is working.");
});

it("leaves a bar after the no", async () => {
  draw({ answered: "deny" });
  expect(page()).toBe("Pepper's scriptDenied · Delete 2 bots");
  await press("Pepper's script");
  expect(page()).toContain("Nothing was deleted.");
});
