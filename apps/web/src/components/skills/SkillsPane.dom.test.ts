// @vitest-environment happy-dom
import { createElement, useMemo, useReducer } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { withSwitch, type AppSkillList, type AppSkillWire, type ImportableSkill } from "../../../../../packages/shared/app-skills";
import type { AppState, Bot } from "@/state/store";

const { SkillsSheet } = await import("./SkillsSheet");
const { forgetSkillReads } = await import("./use-skills");
const { publishLiveFrame } = await import("@/lib/live-events");
const { BotEditorStore, initialState, reducer } = await import("@/state/store");

const bot = (name: string, change: Partial<Bot> = {}) => ({ id: name.toLowerCase(), name, color: "blue", modelSelection: { instanceId: "fake", model: "fake" }, threadId: `${name.toLowerCase()}-main`, tasks: [], messages: [], ...change }) as unknown as Bot;
const skill = (name: string, change: Partial<AppSkillWire> = {}): AppSkillWire => ({ id: name, name, description: `Does ${name}`, source: "test", addedAt: 1, warnings: [], ...change });

interface Device { skills: AppSkillWire[]; found: ImportableSkill[] }
let bots: Bot[], here: Device, laptop: Device, shared: boolean;
let refused: Partial<Record<string, string>>;
let own: Array<{ name: string; description: string; project: true }>;
let slowly: Promise<void> | undefined;
let looksForUpdates: Promise<void> | undefined;
let root: Root, screen: HTMLElement;

function answer(method: string, path: string, on: string | null, body: any, newest = false): { status?: number; body: object } {
  const device = on ? laptop : here;
  if (refused[`${method} ${path}`]) return { status: 409, body: { error: refused[`${method} ${path}`] } };
  if (path === "/api/app-skills" && looksForUpdates && !newest) return { body: { skills: device.skills.map(({ update: _update, ...one }) => one), shared } satisfies AppSkillList };
  if (path === "/api/app-skills") return { body: { skills: device.skills, shared } satisfies AppSkillList };
  if (path === "/api/app-skills/import") {
    if (method === "GET") return { body: { skills: device.found } };
    const taken = device.found.filter((one) => body.ids.includes(one.id));
    device.skills = [...device.skills, ...taken.map(({ name }) => skill(name))];
    device.found = device.found.filter((one) => !taken.includes(one));
    return { body: { skills: [], failed: [], filesLeftOut: 0 } };
  }
  const [, id, rest] = /^\/api\/app-skills\/([^/]+)(\/update)?$/.exec(path) ?? [];
  const change = (to: (one: AppSkillWire) => AppSkillWire) => { device.skills = device.skills.map((one) => (one.id === id ? to(one) : one)); return { body: {} }; };
  if (rest) return change(({ update: _update, ...one }) => ({ ...one, description: "The newer text" }));
  if (id && method === "GET") return { body: { text: `The whole text of ${id}`, files: [] } };
  if (id && method === "DELETE") { device.skills = device.skills.filter((one) => one.id !== id); return { body: {} }; }
  if (id && body.read) return change(({ waiting: _waiting, ...one }) => one);
  if (id) return change((one) => ({ ...one, everyBot: body.everyBot || undefined }));
  const [, botId, ref] = /^\/api\/bots\/([^/]+)\/skills\/?(.*)$/.exec(path) ?? [];
  const patched = method === "PATCH" && /^\/api\/bots\/([^/]+)$/.exec(path)?.[1];
  if (patched) { bots = bots.map((one) => (one.id === patched ? { ...one, ...body } : one)); return { body: {} }; }
  if (ref) bots = bots.map((one) => (one.id === botId ? { ...one, ...withSwitch(one, [...here.skills, ...laptop.skills].find((two) => two.id === ref)!, body.enabled) } : one));
  return { body: { skills: own } };
}

function App({ botId }: { botId?: string }) {
  const [state, dispatch] = useReducer(reducer, { ...initialState, hydrated: true, connected: true, bots, config: { features: {} } as AppState["config"] });
  const value = useMemo(() => ({ state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }), [state]);
  return createElement(BotEditorStore, { value, children: createElement(SkillsSheet, { botId }) });
}

beforeEach(() => {
  bots = [bot("Nova", { skillsOn: ["travel"] }), bot("Quill", { skillsOn: ["travel", "review"] })];
  here = { skills: [skill("notes", { everyBot: true }), skill("pdf"), skill("review"), skill("travel")], found: [] };
  laptop = { skills: [], found: [] };
  shared = true;
  refused = {};
  own = [];
  slowly = undefined;
  looksForUpdates = undefined;
  forgetSkillReads();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://app");
    if (url.pathname.startsWith("/api/bots/")) await slowly;
    const newest = url.searchParams.get("updates") === "now";
    if (newest) await looksForUpdates;
    const { status = 200, body } = answer(init?.method ?? "GET", url.pathname, url.searchParams.get("onDevice"), init?.body ? JSON.parse(String(init.body)) : {}, newest);
    if (init?.method && init.method !== "GET") setTimeout(() => publishLiveFrame({ kind: "skills" }));
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  screen = document.createElement("div");
  document.body.append(screen);
  root = createRoot(screen);
});
afterEach(() => {
  root.unmount();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function until<Found>(find: () => Found | null | undefined | false): Promise<Found> {
  for (let tries = 0; tries < 200; tries++) {
    const found = find();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return expect.fail(`never showed; on screen: ${document.body.textContent}`);
}
const readOut = (element: Element) => {
  const read = element.cloneNode(true) as Element;
  for (const hidden of read.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return read.textContent!;
};
const named = (element: Element) => element.getAttribute("aria-label") ?? element.getAttribute("aria-labelledby")?.split(" ").map((id) => document.getElementById(id)?.textContent).join(" ") ?? readOut(element);
const control = (name: string | RegExp) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => !one.closest("[inert]") && (typeof name === "string" ? named(one).trim() === name : name.test(named(one))));
const press = async (name: string | RegExp) => { const found = await until(() => control(name)); flushSync(() => found.click()); };
const says = (text: string) => until(() => document.body.textContent!.includes(text));
const rows = () => [...screen.querySelectorAll('[data-panel-row^="skill:"]')].map((row) => row.getAttribute("data-panel-row")!.slice(6));
const isOn = (name: string) => control(name)!.getAttribute("aria-checked") === "true";
const usedBy = (name: string) => { const row = screen.querySelector(`[data-panel-row="skill:${name}"]`)!; return row.querySelector('[role="img"]')?.getAttribute("aria-label") ?? row.textContent!.replace(`${name}Does ${name}`, ""); };
const type = (into: string, text: string) => {
  const field = document.querySelector<HTMLInputElement>(`input[placeholder="${into}"]`)!;
  flushSync(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text); field.dispatchEvent(new Event("input", { bubbles: true })); });
};
const doneWord = (name: string) => [...screen.querySelectorAll(`[data-panel-row="skill:${name}"] [role="status"]`)].map(readOut).join("");
async function open(botId?: string): Promise<void> {
  flushSync(() => root.render(createElement(App, { botId })));
  await until(() => rows().length);
}
async function reopen(botId?: string): Promise<void> {
  root.unmount();
  root = createRoot(screen);
  await open(botId);
}

describe("the app's skills for all bots", () => {
  it("say who uses each one, those with something to do first", async () => {
    here.skills = [skill("notes", { everyBot: true }), skill("pdf"), skill("risky", { waiting: "read" }), skill("travel", { update: { app: "claudeCode", changedHere: false } })];
    await open();
    expect(rows()).toEqual(["travel", "risky", "notes", "pdf"]);
    expect([usedBy("notes"), usedBy("pdf"), usedBy("travel")]).toEqual(["Every bot", "Off", "Nova and Quill"]);
  });

  it("follow a change made elsewhere without a reload", async () => {
    await open();
    here.skills = [...here.skills, skill("made-by-a-bot")];
    publishLiveFrame({ kind: "skills" });
    await until(() => rows().includes("made-by-a-bot"));
  });

  it("stay in their places while the page is open, whatever is updated or comes in", async () => {
    const update = { app: "codex", changedHere: false } as const;
    here.skills = [skill("notes"), skill("pdf", { update }), skill("travel", { update })];
    await open();
    await press("Update pdf");
    await until(() => doneWord("pdf") === "Updated");
    here.skills = [...here.skills, skill("another", { update })];
    publishLiveFrame({ kind: "skills" });
    await until(() => rows().includes("another"));
    await press(/^notes/);
    await until(() => !rows().length);
    await press("Back");
    await until(() => rows().length);
    expect([rows(), doneWord("pdf")]).toEqual([["pdf", "travel", "notes", "another"], "Updated"]);
    await reopen();
    expect([rows(), doneWord("pdf")]).toEqual([["travel", "another", "notes", "pdf"], ""]);
  });

  it("show before the other devices have said what is newer, and then offer it without moving a row", async () => {
    let arrive = () => {};
    looksForUpdates = new Promise((resolve) => { arrive = resolve; });
    here.skills = [skill("notes"), skill("pdf"), skill("travel", { update: { app: "codex", changedHere: false } })];
    await open();
    expect([rows(), control("Update travel")]).toEqual([["notes", "pdf", "travel"], undefined]);
    arrive();
    await press("Update travel");
    await until(() => doneWord("travel") === "Updated");
    expect(rows()).toEqual(["notes", "pdf", "travel"]);
  });

  it("offer a late update on the skill's own page too", async () => {
    let arrive = () => {};
    looksForUpdates = new Promise((resolve) => { arrive = resolve; });
    here.skills = [skill("travel", { update: { app: "codex", changedHere: false } })];
    await open();
    await press(/^travel/);
    await says("Remove from the app");
    expect(control("Update travel")).toBeUndefined();
    arrive();
    await press("Update travel");
    await says("Updated");
  });

  it("show what they showed last time while the app is asked again", async () => {
    here.skills = [skill("pdf"), skill("travel", { update: { app: "codex", changedHere: false } })];
    await open();
    await until(() => control("Update travel"));
    root.unmount();
    root = createRoot(screen);
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    flushSync(() => root.render(createElement(App, {})));
    expect([rows(), Boolean(control("Update travel"))]).toEqual([["travel", "pdf"], true]);
  });

  it("take the newer text of an original at once, and ask first when it was changed here too", async () => {
    here.skills = [skill("review", { update: { app: "codex", changedHere: true } }), skill("travel", { update: { app: "claudeCode", changedHere: false } })];
    await open();
    await press("Update travel");
    await until(() => !control("Update travel"));
    await press("Update review");
    await says("Replace your changes to review?");
    await press("Cancel");
    expect(here.skills.find((one) => one.name === "review")!.update).toBeDefined();
    await until(() => !document.querySelector('[role="alertdialog"], [role="dialog"]'));
    await press("Update review");
    await press("Replace");
    await until(() => !control("Update review"));
    expect(here.skills.map((one) => one.description)).toEqual(["The newer text", "The newer text"]);
  });

  it("leave the app after a warning that names who loses one", async () => {
    await open();
    await press(/^travel/);
    await press("Remove from the app");
    await says("Nova and Quill will no longer have it.");
    await press("Remove");
    await until(() => rows().length === 3);
    expect(rows()).toEqual(["notes", "pdf", "review"]);
  });

  it("tell an app with none from a search that finds none, and from a list that did not load", async () => {
    await open();
    type("Search skills", "zebra");
    await says("No skill matches “zebra”");
    await press("Clear search");
    await until(() => rows().length === 4);
    here.skills = [];
    here.found = [{ id: "one", name: "one", description: "", app: "codex" }];
    publishLiveFrame({ kind: "skills" });
    await says("No skills yet");
    expect(control("Import from your AI apps")).toBeDefined();
    root.unmount();
    root = createRoot(screen);
    forgetSkillReads();
    refused["GET /api/app-skills"] = "busy";
    flushSync(() => root.render(createElement(App, {})));
    await says("Couldn't load your skills.");
    refused = {};
    await press("Try again");
    await says("No skills yet");
  });
});

describe("one bot's switches", () => {
  it("show what it has, on first, and save for that bot only", async () => {
    await open("nova");
    expect(rows()).toEqual(["notes", "travel", "pdf", "review"]);
    expect(["notes", "travel", "pdf", "review"].map(isOn)).toEqual([true, true, false, false]);
    await press("pdf");
    await until(() => isOn("pdf"));
    await press("notes");
    await until(() => !isOn("notes"));
    expect(rows(), "a switched row stays under the pointer").toEqual(["notes", "travel", "pdf", "review"]);
    expect(bots.map((one) => [one.skillsOn, one.skillsOff])).toEqual([[["travel", "pdf"], ["notes"]], [["travel", "review"], undefined]]);
    await press("Whose skills to show");
    (await until(() => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((one) => one.textContent === "Quill"))).click();
    await until(() => rows().length && isOn("review"));
    expect(rows(), "another bot's own order").toEqual(["notes", "review", "travel", "pdf"]);
    await reopen("nova");
    expect(rows()).toEqual(["pdf", "travel", "notes", "review"]);
  });

  it("let the person choose what its coding threads use, also while it has no skills", async () => {
    here.skills = [];
    flushSync(() => root.render(createElement(App, { botId: "nova" })));
    await until(() => control("Coding threads use"));
    expect(readOut(control("Coding threads use")!)).toBe("Your AI apps' skills");
    await press("Coding threads use");
    (await until(() => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((one) => one.textContent === "This bot's skills"))).click();
    await until(() => readOut(control("Coding threads use")!) === "This bot's skills");
    expect(bots.map((one) => one.threadsUse)).toEqual(["bot", undefined]);
  });

  it("keep the coding threads row for the bot that is picked, and ask for one while every bot shows", async () => {
    bots = [bot("Nova", { threadsUse: "bot" }), bot("Quill")];
    const pick = async (name: string) => {
      await press("Whose skills to show");
      (await until(() => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((one) => one.textContent === name))).click();
    };
    await open("nova");
    await says("Only for Nova");
    expect(readOut(control("Coding threads use")!)).toBe("This bot's skills");
    await pick("Quill");
    await says("Only for Quill");
    expect(readOut(control("Coding threads use")!)).toBe("Your AI apps' skills");
    await pick("All bots");
    await says("Pick a bot below");
    expect(control("Coding threads use")).toBeUndefined();
  });

  it("show at once, and its project's own under them when those come", async () => {
    own = [{ name: "deploy", description: "Ships it", project: true }];
    let arrive = () => {};
    slowly = new Promise((resolve) => { arrive = resolve; });
    flushSync(() => root.render(createElement(App, { botId: "nova" })));
    await until(() => rows().length);
    expect(rows()).toEqual(["notes", "travel", "pdf", "review"]);
    arrive();
    await until(() => rows().length > 4);
    expect(rows()).toEqual(["notes", "travel", "pdf", "review", "deploy"]);
  });

  it("go back with the reason when the change is refused", async () => {
    refused["PATCH /api/bots/nova/skills/pdf"] = "Nova is busy right now.";
    await open("nova");
    await press("pdf");
    await says("Nova is busy right now.");
    expect(isOn("pdf")).toBe(false);
  });

  it("stay off for a flagged skill until the person has read it", async () => {
    here.skills = [skill("risky", { waiting: "read", warnings: ["run.sh: pipes a download straight into a shell (curl|sh); never enable without understanding why"] })];
    await open("nova");
    expect(control("risky")!.disabled).toBe(true);
    expect(screen.querySelector('[data-panel-row="skill:risky"]')!.textContent).toContain("Downloads something and runs it right away");
    await press("Review risky");
    await says("The whole text of risky");
    await says("run.sh: Downloads something and runs it right away");
    await press("I've read it");
    await until(() => control("risky")?.disabled === false);
    expect(doneWord("risky")).toBe("Reviewed");
  });

  it("are of the bot's own device while the devices have no list in common", async () => {
    shared = false;
    bots = [bot("Nova", { skillsOn: ["travel"] }), bot("Echo", { device: { id: "laptop", name: "Laptop" }, skillsOn: ["garden"] })];
    laptop.skills = [skill("garden"), skill("weather")];
    await open("echo");
    await until(() => rows().includes("garden"));
    expect(rows()).toEqual(["garden", "weather"]);
    await press(/^Import from your AI apps/);
    await says("Nothing new to import");
  });

  it("leave a way back to the other bots when the bot's device has no skills", async () => {
    shared = false;
    bots = [bot("Nova"), bot("Echo", { device: { id: "laptop", name: "Laptop" } })];
    flushSync(() => root.render(createElement(App, { botId: "echo" })));
    await says("No skills yet");
    expect(control("Whose skills to show")).toBeDefined();
  });
});

it("an import brings in what is ticked and leaves the rest where it is", async () => {
  here.found = [{ id: "1", name: "plan", description: "Plans", app: "claudeCode" }, { id: "2", name: "draft", description: "Drafts", app: "claudeCode" }, { id: "3", name: "ship", description: "Ships", app: "codex" }];
  await open();
  await press(/^Import from your AI apps/);
  const tick = (name: string) => until(() => [...screen.querySelectorAll<HTMLElement>('[role="checkbox"]')].find((one) => one.textContent!.startsWith(name))).then((box) => flushSync(() => box.click()));
  await until(() => control("Import skills")?.disabled);
  await tick("plan");
  await press("Import 1 skill");
  await until(() => rows().includes("plan"));
  expect(rows()).toEqual(["notes", "pdf", "review", "travel", "plan"]);
  await press(/^Import from your AI apps/);
  await until(() => screen.querySelector('[role="checkbox"]'));
  expect([...screen.querySelectorAll('[role="checkbox"]')].map((one) => one.textContent)).toEqual(["draftDrafts", "shipShips"]);
});
