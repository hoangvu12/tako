import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it } from "vite-plus/test";

import type { BotRecord } from "../store.ts";
import { botsWithSkills, giveSkill, skillMd, switchedOn } from "../testing/app-skills.ts";
import { APP_SKILLS_DIR } from "./files.ts";
import { ownSkills, removeOwnSkill, replaceOwnSkill, type OwnSkill } from "./own-skills.ts";
import { shareOutSkills } from "./share-out.ts";

const FILE = join(APP_SKILLS_DIR, "skills.json");
const { store, skills, newBot: createBot } = botsWithSkills();
let made: string[];
beforeEach(() => { made = []; });
function newBot(profile: Partial<BotRecord> = {}): BotRecord {
  const bot = createBot({ defaultBot: undefined, ...profile });
  made.push(bot.id);
  return bot;
}
const everyBot = () => made.map((id) => store.bot(id)!);
const writer = createBot();

function savedSkill(name: string, saved: Record<string, unknown> = {}, text?: string): Record<string, unknown> & { id: string } {
  const { appliedStageId: _stage, ...skill } = giveSkill(writer, name, text ? { skillMd: text } : {}) as OwnSkill;
  removeOwnSkill(writer.id, name);
  return { ...skill, id: `id-${name}`, source: "learn:conversation", ...saved };
}
function savedList(saved: object[], earlier: object[] = []) {
  mkdirSync(APP_SKILLS_DIR, { recursive: true });
  writeFileSync(FILE, JSON.stringify({ skills: saved, earlier }));
}
const update = (more: Partial<Parameters<typeof shareOutSkills>[0]> = {}) => shareOutSkills({
  bots: everyBot, save: (id, patch) => { store.patchBot(id, patch); }, curator: { clocksOf: () => ({}) }, ...more,
});
const has = (bot: BotRecord) => ownSkills(bot.id).map((skill) => `${skill.name}${skill.off ? " (off)" : ""}`);
const switches = (skillsOn: string[], skillsOff?: string[]) => ({ skillsOn, ...(skillsOff ? { skillsOff } : {}) }) as Partial<BotRecord>;

it("each skill goes to the bots that had it on, one for every bot to all but those that left it out", () => {
  const nova = newBot(switches(["id-travel", "old-name-of-minutes"])), quill = newBot(switches(["id-travel"], ["id-house", "from-the-project"])), rivet = newBot();
  savedList([savedSkill("travel"), savedSkill("minutes", { aliases: ["old-name-of-minutes"] }), savedSkill("house", { everyBot: true })]);
  update();
  expect([has(nova), has(quill), has(rivet)]).toEqual([["house", "minutes", "travel"], ["travel"], ["house"]]);
  expect(switchedOn(skills, nova).map((skill) => skill.name).sort()).toEqual(["house", "minutes", "travel"]);
  expect(store.bot(quill.id)!.skillsOff).toEqual(["from-the-project"]);
  expect(store.bot(nova.id)).not.toHaveProperty("skillsOn", expect.anything());
});

it("one no bot had on goes, switched off, to the bot that made it, or to the main bot when nothing says who did", () => {
  const main = newBot({ defaultBot: {} }), nova = newBot(), quill = newBot(), scout = newBot();
  savedList([
    savedSkill("written", { source: `bot:${nova.id}` }), savedSkill("found", { source: "https://example.test/SKILL.md", foundBy: quill.id }), savedSkill("learned"),
    savedSkill("dropped", { source: "workspace folder", origins: [{ app: "folder", path: join("workspaces", scout.id, "skills", "dropped"), importedRevision: "x" }] }),
    savedSkill("by-hand", { source: "pasted" }), savedSkill("a-link", { source: "https://example.test/other.md" }),
  ]);
  update({ curator: { clocksOf: (botId) => (botId === quill.id ? { learned: { createdAt: 1 } } : {}) as never } });
  expect([has(main), has(nova), has(quill), has(scout)]).toEqual([["a-link (off)", "by-hand (off)"], ["written (off)"], ["found (off)", "learned (off)"], ["dropped (off)"]]);
});

it("one no bot had on stays, switched off, on a computer the main bot does not live on, and waits there for a first bot", () => {
  savedList([savedSkill("a-link", { source: "https://example.test/other.md" })]);
  update();
  const nova = newBot();
  update();
  expect(has(nova)).toEqual(["a-link (off)"]);
});

it("a bot whose move the update cut off gets its skills, one that has moved away does not", () => {
  const moving = (state: "moving" | "moved") => ({ ...switches(["id-travel"]), movedTo: { team: { id: "other", name: "Other" }, state, at: 1 } });
  const nova = newBot(moving("moving")), quill = newBot(moving("moved"));
  savedList([savedSkill("travel")]);
  update();
  expect([has(nova), has(quill)]).toEqual([["travel"], []]);
});

it("a first start cut off before the old list is gone costs no skill a bot wrote since", () => {
  const nova = newBot(switches(["id-travel"]));
  savedList([savedSkill("travel")]);
  expect(() => update({ save: () => { throw new Error("cut off"); } })).toThrow("cut off");
  giveSkill(nova, "written-since");
  update();
  expect(has(nova)).toEqual(["travel", "written-since"]);
  expect(existsSync(FILE)).toBe(false);
});

it("an old list that comes back after it was shared out changes nothing a bot holds, and brings back nothing it removed", () => {
  const main = newBot({ defaultBot: {} }), nova = newBot(switches(["id-travel", "id-minutes", "id-house"]));
  const list = [savedSkill("travel"), savedSkill("minutes"), savedSkill("house"), savedSkill("unused")];
  savedList(list);
  update();
  giveSkill(nova, "written-since");
  removeOwnSkill(nova.id, "minutes");
  expect(replaceOwnSkill(nova.id, "house", { skillMd: skillMd("house", "Better rules."), files: [] }, { by: "person" })).not.toHaveProperty("error");
  const held = () => [main, nova].map((bot) => ownSkills(bot.id));
  const before = held();
  savedList([...list, savedSkill("new-on-the-list")]);
  update();
  expect(has(main)).toEqual(["new-on-the-list (off)", "unused (off)"]);
  removeOwnSkill(main.id, "new-on-the-list");
  expect(held()).toEqual(before);
  expect(existsSync(FILE)).toBe(false);
});

it("copies of an AI app's skills go, one changed in Tako stays", () => {
  const nova = newBot(switches(["id-pdf", "id-review"]));
  const pdf = savedSkill("pdf"), review = savedSkill("review");
  const imported = (revision: unknown) => ({ source: "~/.claude/skills/x", origins: [{ device: "d", app: "claudeCode", path: "/x", importedRevision: revision }] });
  savedList([{ ...pdf, ...imported(pdf.revision) }, { ...review, ...imported("0".repeat(64)) }]);
  update();
  expect(has(nova)).toEqual(["review"]);
});

it("happens once: a skill removed afterwards stays removed at the next start", () => {
  const nova = newBot(switches(["id-travel"]));
  savedList([savedSkill("travel")]);
  update();
  expect(existsSync(FILE)).toBe(false);
  removeOwnSkill(nova.id, "travel");
  update();
  expect(has(nova)).toEqual([]);
});

it("changes nothing when the old list cannot be read", () => {
  const nova = newBot(switches(["id-travel"]));
  mkdirSync(APP_SKILLS_DIR, { recursive: true });
  writeFileSync(FILE, "{ half a fi");
  expect(() => update()).toThrow();
  expect(existsSync(FILE)).toBe(true);
  expect(store.bot(nova.id)).toMatchObject({ skillsOn: ["id-travel"] });
});
