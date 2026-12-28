// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { publishLiveFrame } from "@/lib/live-events";
import { pathOnDevice } from "@/lib/on-device";
import { installTransport } from "@/mobile/transport/transport";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { botNamed, close, closeScreen, control, holdEveryRequest, isOn, offers, onScreen, openScreen, press, says, settled, show, skill, type, until, type Asked } from "@/components/organisms/skills/testing/skills-screen";

const nova = botNamed("nova", "Nova"), moss = botNamed("moss", "Moss");
const LIST = "/api/bots/nova/skills", TEXT = `${LIST}/travel`;
const listOf = (...names: string[]) => ({ skills: names.map((name) => skill(name)), engineSkills: [] });
const travel = (enabled: boolean) => ({ skills: [skill("travel", { enabled })] });
const toRead = { skills: [skill("travel", { enabled: false, waiting: "read" })] };
const textOf = (text: string) => ({ text, files: [] });
const skillsChanged = () => publishLiveFrame({ kind: "skills" });

let asked: Asked[], leavePlace: () => void;
const sent = (to: string) => asked.filter((one) => one.to === to);
const request = (to: string, nth = 1) => until(() => sent(to)[nth - 1]);
const reply = async (to: string, body: object, { nth = 1, status = 200 } = {}) => {
  (await request(to, nth)).reply(body, status);
  await settled();
};

beforeEach(() => {
  forgetAnswers();
  vi.stubGlobal("EventSource", class {});
  asked = holdEveryRequest();
  leavePlace = () => {};
  openScreen();
});
afterEach(async () => {
  await closeScreen();
  leavePlace();
  vi.unstubAllGlobals();
});

function enter(place: string, token: string): void {
  leavePlace();
  leavePlace = installTransport({ kind: "bearer", origin: `https://${place}.test`, token });
}

async function openToRead(): Promise<void> {
  show({ bot: nova });
  await reply(`GET ${LIST}`, toRead);
  await press(/^travel/);
  await reply(`GET ${TEXT}`, textOf("First text."));
  await says("First text.");
}

it("another server starts with nothing of the one before, and nothing of the one before reaches it later", async () => {
  enter("first", "first-token");
  show({ bot: nova });
  await reply(`GET https://first.test${LIST}`, listOf("travel", "shared"));
  await press("Use shared");
  await press("Use shared");
  const save = await request(`PATCH https://first.test${LIST}/shared`);
  skillsChanged();
  const late = await request(`GET https://first.test${LIST}`, 2);
  close();

  enter("second", "second-token");
  show({ bot: nova });
  expect(control("Use travel")).toBeUndefined();
  expect(late.isLetGo()).toBe(true);
  await reply(`GET https://second.test${LIST}`, listOf("shared", "theirs"));
  await until(() => control("Use theirs"));
  late.reply(listOf("travel"));
  save.reply({ ok: true });
  await settled();
  expect([isOn("Use shared"), Boolean(control("Use theirs")), Boolean(control("Use travel"))]).toEqual([true, true, false]);
  expect(asked.filter((one) => one.to.startsWith("PATCH https://second.test"))).toEqual([]);
  expect(sent(`GET https://second.test${LIST}`)).toHaveLength(1);
});

it("the same server on another route keeps what it had", async () => {
  enter("home", "one-token");
  show({ bot: nova });
  await reply(`GET https://home.test${LIST}`, listOf("travel"));
  close();
  enter("away", "one-token");
  show({ bot: nova });
  expect(isOn("Use travel")).toBe(true);
  await settled();
  expect(sent(`GET https://away.test${LIST}`)).toEqual([]);
});

it("each computer is asked for its own list and gets its own saves, whichever answers last", async () => {
  const there = pathOnDevice(LIST, "laptop"), laptop = { id: "laptop", name: "Laptop", offline: false };
  show({ bot: nova });
  await reply(`GET ${LIST}`, listOf("shared", "here"));
  await press("Use shared");
  const saveHere = await request(`PATCH ${LIST}/shared`);
  show({ bot: nova, device: laptop });
  await reply(`GET ${there}`, listOf("shared", "there"));
  await press("Use there");
  await reply(`PATCH ${pathOnDevice(`${LIST}/there`, "laptop")}`, { ok: true });
  saveHere.reply({ ok: true });
  await settled();
  expect([isOn("Use shared"), isOn("Use there"), Boolean(control("Use here"))]).toEqual([true, false, false]);
  show({ bot: nova });
  expect([isOn("Use shared"), isOn("Use here"), Boolean(control("Use there"))]).toEqual([false, true, false]);
});

it("a text is approved only while its newest read is on screen", async () => {
  await openToRead();
  expect(offers("I've read it")).toBe(true);
  skillsChanged();
  await until(() => !offers("I've read it"));
  expect(sent(`GET ${TEXT}`), "before the new text is even asked for").toHaveLength(1);
  const failing = await request(`GET ${TEXT}`, 2);
  await says("First text.");
  failing.reply({ error: "no" }, 500);
  await until(() => control("Couldn't refresh. Try again"));
  expect(offers("I've read it"), "after a refresh that failed").toBe(false);
  await press("Couldn't refresh. Try again");
  const retried = await request(`GET ${TEXT}`, 3);
  expect(offers("I've read it"), "while it is tried again").toBe(false);
  retried.reply(textOf("Second text."));
  await says("Second text.");
  await until(() => offers("I've read it"));
});

it("a text that was replaced while it was on its way never shows", async () => {
  await openToRead();
  skillsChanged();
  const older = await request(`GET ${TEXT}`, 2);
  skillsChanged();
  const newer = await request(`GET ${TEXT}`, 3);
  newer.reply(textOf("Third text."));
  await says("Third text.");
  older.reply(textOf("Second text."));
  await settled();
  expect([onScreen().includes("Third text."), onScreen().includes("Second text."), offers("I've read it")]).toEqual([true, false, true]);
});

it("a text cannot be edited or saved over while a newer one is on its way", async () => {
  await openToRead();
  await press("Edit Instructions");
  type(await until(() => document.querySelector("textarea")), "My own text.");
  expect(offers("Save")).toBe(true);
  skillsChanged();
  await request(`GET ${TEXT}`, 2);
  expect(offers("Save")).toBe(false);
});

it("a save that ends late does not put its choice over a newer answer", async () => {
  show({ bot: nova });
  await reply(`GET ${LIST}`, travel(true));
  await press("Use travel");
  const save = await request(`PATCH ${TEXT}`);
  skillsChanged();
  await reply(`GET ${LIST}`, travel(true), { nth: 2 });
  save.reply({ ok: true });
  await reply(`GET ${LIST}`, { error: "no" }, { nth: 3, status: 500 });
  await until(() => control("Couldn't refresh. Try again"));
  expect(isOn("Use travel")).toBe(true);
});

it("a save that went through keeps its choice when the refresh after it fails", async () => {
  show({ bot: nova });
  await reply(`GET ${LIST}`, travel(true));
  await press("Use travel");
  await reply(`PATCH ${TEXT}`, { ok: true });
  await reply(`GET ${LIST}`, { error: "no" }, { nth: 2, status: 500 });
  await until(() => control("Couldn't refresh. Try again"));
  expect(isOn("Use travel")).toBe(false);
});

it("two choices refused in the other order each go back, with the reason on their own row", async () => {
  show({ bot: nova });
  await reply(`GET ${LIST}`, listOf("pdf", "travel"));
  await press("Use pdf");
  await press("Use travel");
  await reply(`PATCH ${TEXT}`, { error: "Travel is in use." }, { status: 409 });
  await reply(`PATCH ${LIST}/pdf`, { error: "Pdf is in use." }, { status: 409 });
  await says("Travel is in use.");
  await says("Pdf is in use.");
  expect([isOn("Use pdf"), isOn("Use travel")]).toEqual([true, true]);
});

it("why a save failed is still there after leaving, never shows for another bot, and goes with the next save", async () => {
  show({ bot: nova });
  await reply(`GET ${LIST}`, travel(true));
  await press("Use travel");
  close();
  await reply(`PATCH ${TEXT}`, { error: "Travel is in use." }, { status: 409 });
  show({ bot: nova });
  await says("Travel is in use.");
  show({ bot: moss });
  await reply("GET /api/bots/moss/skills", travel(true));
  expect(isOn("Use travel")).toBe(true);
  expect(onScreen()).not.toContain("Travel is in use.");
  show({ bot: nova });
  await says("Travel is in use.");
  await press("Use travel");
  await until(() => !onScreen().includes("Travel is in use."));
});

it("a first read that failed is asked again by Try again and by opening the page again, and not while it stays open or closed", async () => {
  show({ bot: nova });
  await reply(`GET ${LIST}`, { error: "no" }, { status: 500 });
  await says("Couldn't load your skills.");
  await settled();
  expect(sent(`GET ${LIST}`), "the page stays open").toHaveLength(1);
  await press("Try again");
  await reply(`GET ${LIST}`, { error: "no" }, { nth: 2, status: 500 });
  await says("Couldn't load your skills.");
  close();
  await settled();
  expect(sent(`GET ${LIST}`), "nobody looks").toHaveLength(2);
  show({ bot: nova });
  await reply(`GET ${LIST}`, listOf("travel"), { nth: 3 });
  expect(isOn("Use travel")).toBe(true);
});

it("a read nobody waits for any more is let go", async () => {
  show({ bot: nova });
  const read = await request(`GET ${LIST}`);
  close();
  await settled();
  expect(read.isLetGo()).toBe(true);
});

it("a burst of changes and the end of the save that made them ask once", async () => {
  show({ bot: nova });
  await reply(`GET ${LIST}`, travel(true));
  await press("Use travel");
  const save = await request(`PATCH ${TEXT}`);
  skillsChanged();
  skillsChanged();
  save.reply({ ok: true });
  await new Promise((done) => setTimeout(done, 10));
  skillsChanged();
  await reply(`GET ${LIST}`, travel(false), { nth: 2 });
  await settled();
  expect(sent(`GET ${LIST}`)).toHaveLength(2);
  expect(isOn("Use travel")).toBe(false);
});

it("saving a skill's text reads it once more, not twice", async () => {
  await openToRead();
  await press("Edit Instructions");
  type(await until(() => document.querySelector("textarea")), "My own text.");
  await press("Save");
  await reply(`PUT ${TEXT}/file`, { ok: true });
  await reply(`GET ${LIST}`, toRead, { nth: 2 });
  await reply(`GET ${TEXT}`, textOf("My own text."), { nth: 2 });
  await until(() => !document.querySelector("textarea"));
  await says("My own text.");
  expect(sent(`GET ${TEXT}`)).toHaveLength(2);
});

it("a saved text stays in its field until the newest read shows it, also when another change interrupts that read", async () => {
  await openToRead();
  await press("Edit Instructions");
  type(await until(() => document.querySelector("textarea")), "My own text.");
  await press("Save");
  await reply(`PUT ${TEXT}/file`, { ok: true });
  await reply(`GET ${LIST}`, toRead, { nth: 2 });
  await request(`GET ${TEXT}`, 2);
  skillsChanged();
  await reply(`GET ${LIST}`, toRead, { nth: 3 });
  expect(Boolean(document.querySelector("textarea"))).toBe(true);
  await reply(`GET ${TEXT}`, textOf("My own text."), { nth: 3 });
  await until(() => !document.querySelector("textarea"));
  expect(onScreen()).toContain("My own text.");
});

it("a read that began before a save does not undo it", async () => {
  show({ bot: nova });
  await reply(`GET ${LIST}`, travel(true));
  skillsChanged();
  const before = await request(`GET ${LIST}`, 2);
  await press("Use travel");
  const save = await request(`PATCH ${TEXT}`);
  before.reply(travel(true));
  await settled();
  save.reply({ ok: true });
  await reply(`GET ${LIST}`, { error: "no" }, { nth: 3, status: 500 });
  await until(() => control("Couldn't refresh. Try again"));
  expect(isOn("Use travel")).toBe(false);
});

it("a skill's own page says when its list did not load, and tries again there", async () => {
  await openToRead();
  skillsChanged();
  await reply(`GET ${LIST}`, { error: "no" }, { nth: 2, status: 403 });
  await says("Couldn't load your skills.");
  await press("Try again");
  await reply(`GET ${LIST}`, toRead, { nth: 3 });
  await until(() => control("Remove this skill"));
});

it("the panel's skills line says when its refresh failed, beside what it had", async () => {
  show({ bot: nova, line: true });
  await reply(`GET ${LIST}`, travel(true));
  await says("1 on");
  skillsChanged();
  await reply(`GET ${LIST}`, { error: "no" }, { nth: 2, status: 500 });
  await says("Couldn't load");
  expect(onScreen()).toContain("1 on");
});

it("nothing shows above the skills until it is known which AI the bot uses", async () => {
  show({ bot: nova, instances: [] });
  await reply(`GET ${LIST}`, travel(true));
  expect([control("Add from a link"), control("Use travel")]).toEqual([undefined, undefined]);
  show({ bot: nova });
  await until(() => control("Use the AI app's skills") && control("Add from a link") && control("Use travel"));
});
