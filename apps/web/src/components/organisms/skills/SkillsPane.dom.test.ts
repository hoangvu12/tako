// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { publishLiveFrame, publishMissedFrames } from "@/lib/live-events";
import { noteRefusedRequest, resetSessionEnded, sessionEnded } from "@/lib/session-ended";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { SkillChange } from "../../../../../../packages/shared/app-skills";
import type { BotSkill } from "@/state/server-data/bot-skills";
import type { Bot } from "@/state/store";
import { botNamed, close, closeScreen, control, isOn, offers, openScreen, press, says, settled, show as showing, skill, type, until } from "@/components/organisms/skills/testing/skills-screen";

let nova: Bot, skills: BotSkill[], refused: string | undefined, texts: Record<string, string>, files: Record<string, string>, changes: SkillChange[], rolledBack: string[];
let asked: string[], held: Promise<void> | null, device: { id: string; name: string; offline: boolean } | null;
const LIST = "GET /api/bots/nova/skills";
const lists = () => asked.filter((one) => one.startsWith(LIST) && !one.startsWith(`${LIST}/`)).length;
function hold(): () => void {
  let release = () => {};
  held = new Promise((done) => { release = () => { held = null; done(); }; });
  return release;
}

function answer(method: string, path: string, body: any): { status?: number; body: object } {
  if (path === "/api/bots/nova" && method === "PATCH") { nova = { ...nova, ...body }; return { body: { bot: nova } }; }
  const [, name] = /^\/api\/bots\/nova\/skills\/?(.*)$/.exec(path) ?? [];
  if (name === undefined) return { body: {} };
  const [, changed] = /^(.+)\/changes$/.exec(name) ?? [], [, of, act] = /^(.+)\/(file|roll-back)$/.exec(name) ?? [];
  if (changed) return { body: { changes } };
  if (of && refused) return { status: 409, body: { error: refused } };
  if (of && act === "file") { (files[body.file] === undefined ? texts : files)[body.file === "SKILL.md" ? of : body.file] = body.text; return { body: { ok: true } }; }
  if (of) { rolledBack.push(body.change); return { body: { ok: true } }; }
  if (!name) {
    if (method === "POST") skills = [...skills, skill("packing")];
    return { body: { skills, engineSkills: [], errors: [] } };
  }
  if (method === "GET") return { body: { text: texts[name] ?? `The whole text of ${name}`, files: Object.entries(files).map(([path, content]) => ({ path, content })) } };
  if (refused) return { status: 409, body: { error: refused } };
  if (method === "DELETE") skills = skills.filter((one) => one.name !== name);
  else skills = skills.map((one) => (one.name === name ? (body.read ? { ...one, waiting: undefined } : { ...one, enabled: body.enabled }) : one));
  return { body: { ok: true } };
}

beforeEach(() => {
  nova = botNamed("nova", "Nova");
  skills = [skill("pdf", { enabled: false }), skill("travel")];
  texts = {};
  files = { "prices.md": "Look twice." };
  changes = [];
  rolledBack = [];
  refused = undefined;
  resetSessionEnded();
  forgetAnswers();
  asked = [];
  held = null;
  device = null;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://app"), method = init?.method ?? "GET";
    asked.push(`${method} ${url.pathname}${url.search}`);
    await held;
    const { status = 200, body } = answer(method, url.pathname, init?.body ? JSON.parse(String(init.body)) : {});
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  openScreen();
});
afterEach(async () => {
  await closeScreen();
  vi.unstubAllGlobals();
});

const show = () => showing({ bot: nova, device });
async function open(until: string): Promise<void> {
  show();
  await says(until);
}
const SWITCH = "Use the AI app's skills";

it.each([["claude", true], ["codex", true], ["pi", true], ["gemini", false], ["grok", false]])("on %s the switch for the AI app's skills shows: %s", async (instanceId, shows) => {
  nova = { ...nova, modelSelection: { instanceId, model: "m" } };
  await open("travel");
  expect(Boolean(control(SWITCH))).toBe(shows);
  if (shows) expect(isOn(SWITCH), "a bot starts with it on").toBe(true);
});

it("a bot's own skill switches off and on, and goes back with the reason when that is refused", async () => {
  await open("travel");
  expect([isOn("Use travel"), isOn("Use pdf")]).toEqual([true, false]);
  await press("Use travel");
  await until(() => !isOn("Use travel"));
  expect(skills.map((one) => one.enabled)).toEqual([false, false]);
  refused = "Nova is busy right now.";
  await press("Use pdf");
  await says("Nova is busy right now.");
  expect(isOn("Use pdf")).toBe(false);
});

it("a skill opens with its text and files, changes in place, and leaves after a yes", async () => {
  await open("travel");
  await press(/^travel/);
  await says("The whole text of travel");
  await says("Look twice.");
  await press("Edit Instructions");
  type(await until(() => document.querySelector("textarea")), "Plans trips.");
  await press("Save");
  await until(() => !document.querySelector("textarea"));
  await says("Plans trips.");
  await press("Remove this skill");
  await says("Remove travel?");
  await press("Remove");
  await until(() => control("Use pdf") && !control(/^travel/));
  expect(skills.map((one) => one.name)).toEqual(["pdf"]);
});

it("a file beside the instructions is edited in place, and says on the spot why it was not saved", async () => {
  await open("travel");
  await press(/^travel/);
  await press("Edit prices.md");
  type(await until(() => document.querySelector("textarea")), "Look three times.");
  refused = "Nova is busy right now.";
  await press("Save");
  await says("Nova is busy right now.");
  expect(document.querySelector("textarea")!.value).toBe("Look three times.");
  await press("Cancel");
  await until(() => offers("Edit prices.md"));
  await press("Edit prices.md");
  expect(document.body.textContent).not.toContain("Nova is busy right now.");
  type(await until(() => document.querySelector("textarea")), "Look three times.");
  refused = undefined;
  await until(() => offers("Save"));
  await press("Save");
  await until(() => !document.querySelector("textarea"));
  await says("Look three times.");
  await says("The whole text of travel");
});

it("a file that changed while it was open for editing is not saved over", async () => {
  await open("travel");
  await press(/^travel/);
  await press("Edit prices.md");
  type(await until(() => document.querySelector("textarea")), "Look three times.");
  files["prices.md"] = "Nova's newer text.";
  publishLiveFrame({ kind: "skills" });
  await says("This file changed while you were editing it.");
  expect([document.querySelector("textarea")!.value, offers("Save")]).toEqual(["Look three times.", false]);
  await press("Cancel");
  await says("Nova's newer text.");
});

it("the changes of a skill open line by line, and rolling back an older one says what goes with it", async () => {
  const change = (id: string, more: Partial<SkillChange>): SkillChange => ({ id, at: Date.now(), by: "person", did: "edited", canRollBack: true, files: [{ path: "prices.md", before: "one\ntwo\n", after: "one\nthree\n" }], ...more });
  changes = [change("c3", {}), change("c2", { by: { botId: "nova" }, line: "Added a Risks section" }), change("c1", { by: { botId: "nova" }, did: "wrote", canRollBack: false })];
  skills = [skill("travel", { changes: 3 })];
  await open("travel");
  await press(/^travel/);
  await press("Changes 3");
  await says("Changes are kept for 30 days.");
  await says("Wrote the skill");
  expect([...document.querySelectorAll("button")].filter((one) => one.textContent === "Roll back")).toHaveLength(2);
  expect(document.body.textContent).not.toContain("three");
  await press("You edited prices.md");
  await says("three");
  const older = [...document.querySelectorAll("button")].filter((one) => one.textContent === "Roll back")[1]!;
  older.click();
  await says("The change made after it is undone too.");
  await until(() => document.querySelector('[role="alertdialog"], [role="dialog"]'));
  [...document.querySelector('[role="alertdialog"], [role="dialog"]')!.querySelectorAll("button")].find((one) => one.textContent === "Roll back")!.click();
  await until(() => rolledBack.length);
  expect(rolledBack).toEqual(["c2"]);
});

it("a flagged skill stays off until the person has read it", async () => {
  skills = [skill("risky", { enabled: false, waiting: "read", warnings: ["run.sh: pipes a download straight into a shell (curl|sh); never enable without understanding why"] })];
  await open("Downloads something and runs it right away");
  expect(control("Use risky")!.disabled).toBe(true);
  await press(/^risky/);
  await press("I've read it");
  await until(() => !document.body.textContent!.includes("What the safety check found"));
});

it("a skill from a link, one the bot wrote meanwhile and those of its folder show without a reload", async () => {
  skills = [];
  await open("No skills yet.");
  await press("Add from a link");
  type(await until(() => document.querySelector<HTMLInputElement>('input[placeholder="https://github.com/owner/repo"]')), "acme/skills");
  await press("Add");
  await until(() => control("Use packing"));
  skills = [...skills, skill("written"), skill("deploy", { project: true })];
  publishLiveFrame({ kind: "skills" });
  await until(() => control("Use written"));
  await says("From its folder");
  await press("deploy");
  await until(() => !isOn("deploy"));
});

it("tells a list that did not load from a bot without skills", async () => {
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
  await open("Couldn't load your skills.");
  expect(document.body.textContent).not.toContain("No skills yet.");
});

it("opened a second time it shows its list at once and asks nothing", async () => {
  await open("travel");
  await settled();
  const before = asked.length;
  close();
  show();
  expect(Boolean(control("Use travel"))).toBe(true);
  await settled();
  expect(asked.slice(before)).toEqual([]);
});

it("a change while it was closed makes the next opening ask again, with the old list on screen meanwhile", async () => {
  await open("travel");
  close();
  skills = [...skills, skill("written")];
  publishLiveFrame({ kind: "skills" });
  await settled();
  expect(lists(), "nobody looks at it, so nothing is asked").toBe(1);
  const release = hold();
  show();
  expect([Boolean(control("Use travel")), Boolean(control("Use written"))]).toEqual([true, false]);
  release();
  await until(() => control("Use written"));
  expect(lists()).toBe(2);
});

it("an event that comes while the first answer is on its way is not lost", async () => {
  const release = hold();
  show();
  await until(() => lists() === 1);
  publishLiveFrame({ kind: "skills" });
  await until(() => lists() === 2);
  release();
  await until(() => control("Use travel"));
});

it("missed events make it ask again", async () => {
  await open("travel");
  skills = [skill("written")];
  publishMissedFrames();
  await until(() => control("Use written") && !control("Use travel"));
});

it("a refresh that fails keeps the list and says so, and trying again clears that", async () => {
  await open("travel");
  const answers = globalThis.fetch;
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
  publishLiveFrame({ kind: "skills" });
  await until(() => control("Couldn't refresh. Try again"));
  expect(isOn("Use travel")).toBe(true);
  vi.stubGlobal("fetch", answers);
  await press("Couldn't refresh. Try again");
  await until(() => !control("Couldn't refresh. Try again"));
  expect(isOn("Use travel")).toBe(true);
});

it("a list this person may no longer read leaves the screen", async () => {
  await open("travel");
  const answers = globalThis.fetch;
  vi.stubGlobal("fetch", (input: string) => (input.includes("/skills") ? Promise.resolve(new Response(JSON.stringify({ error: "no" }), { status: 403 })) : answers(input)));
  publishLiveFrame({ kind: "skills" });
  await until(() => !control("Use travel"));
});

it("signing out drops the list", async () => {
  await open("travel");
  close();
  const answers = globalThis.fetch;
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "signed out" }), { status: 401 }));
  noteRefusedRequest();
  await until(sessionEnded);
  resetSessionEnded();
  vi.stubGlobal("fetch", answers);
  const release = hold();
  show();
  expect(control("Use travel")).toBeUndefined();
  release();
  await until(() => control("Use travel"));
});

it("another device's list never shows under this device", async () => {
  await open("travel");
  close();
  const release = hold();
  device = { id: "laptop", name: "Laptop", offline: false };
  show();
  expect(control("Use travel")).toBeUndefined();
  skills = [skill("there")];
  release();
  await until(() => control("Use there"));
  close();
  device = null;
  show();
  expect([Boolean(control("Use travel")), Boolean(control("Use there"))]).toEqual([true, false]);
});

it("a switch shows at once, and pressed again before the save is through it keeps the newest choice", async () => {
  await open("travel");
  const release = hold();
  await press("Use travel");
  await until(() => !isOn("Use travel"));
  expect(control("Use travel")!.disabled).toBe(false);
  await press("Use travel");
  await until(() => isOn("Use travel"));
  release();
  await until(() => asked.filter((one) => one.startsWith("PATCH")).length === 2);
  await settled();
  expect([isOn("Use travel"), skills.find((one) => one.name === "travel")!.enabled]).toEqual([true, true]);
});

it("a skill's text is read afresh on every opening, never shown from memory", async () => {
  await open("travel");
  await press(/^travel/);
  await says("The whole text of travel");
  close();
  await settled();
  texts.travel = "Rewritten since.";
  const release = hold();
  await open("Its own skills");
  await press(/^travel/);
  expect(document.body.textContent).not.toContain("The whole text of travel");
  release();
  await says("Rewritten since.");
});
