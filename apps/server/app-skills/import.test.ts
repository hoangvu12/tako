import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { thisMachine } from "../setup-import.ts";
import { aloneLink, skillInApp, skillMd } from "../testing/app-skills.ts";
import { APP_SKILLS_DIR } from "./files.ts";
import { createSkillImport, type SkillImportDeps } from "./import.ts";
import { addAppSkill, appSkill, appSkills, appSkillText, putBackAppSkill, removeAppSkill, replaceAppSkill } from "./list.ts";

let home: string;
const at = (path: string) => join(home, ...path.split("/"));
function put(path: string, text: string) {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), text);
}
const imports = () => createSkillImport({ link: aloneLink, machine: () => ({ ...thisMachine(), home, env: {} }) });
const importable = async () => (await imports().importable()).map((skill) => `${skill.name} from ${skill.app}`);
async function bringIn(...names: string[]) {
  const wanted = (await imports().importable()).filter((skill) => names.includes(skill.name)).map((skill) => skill.id);
  return imports().bringIn(wanted);
}
const updates = async () => Object.fromEntries([...await imports().updates()].map(([id, update]) => [appSkill(id)!.name, update]));

beforeEach(() => {
  rmSync(APP_SKILLS_DIR, { recursive: true, force: true });
  home = mkdtempSync(join(tmpdir(), "dusk-skill-import-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("the skills to import", () => {
  it("say how often Claude Code used them, and nothing where it did not count or the skill is Codex's", async () => {
    for (const name of ["pdf", "travel"]) put(`.claude/skills/${name}/SKILL.md`, skillMd(name));
    put(".codex/skills/review/SKILL.md", skillMd("review"));
    put(".claude.json", JSON.stringify({ skillUsage: { pdf: { usageCount: 12, lastUsedAt: 1 }, review: { usageCount: 3, lastUsedAt: 1 } } }));
    expect((await imports().importable()).map(({ name, uses }) => [name, uses])).toEqual([["pdf", 12], ["travel", undefined], ["review", undefined]]);
    put(".claude.json", JSON.stringify({ skillUsage: "none" }));
    expect((await imports().importable()).map((skill) => skill.uses)).toEqual([undefined, undefined, undefined]);
  });

  it("leave out the ones the app has, and offer a removed one again", async () => {
    for (const name of ["pdf", "travel"]) put(`.claude/skills/${name}/SKILL.md`, skillMd(name));
    skillInApp("travel");
    expect(await importable()).toEqual(["pdf from claudeCode"]);
    await bringIn("pdf");
    expect(await importable()).toEqual([]);
    removeAppSkill(appSkill("pdf")!.id);
    expect(await importable()).toEqual(["pdf from claudeCode"]);
  });

  it("all come in when apps' folders have another skill under one name, the later ones named after their app", async () => {
    put(".claude/skills/review/SKILL.md", skillMd("review", "One way."));
    put(".codex/skills/review/SKILL.md", skillMd("review", "Another way."));
    put(".agents/skills/review/SKILL.md", skillMd("review", "A third way."));
    expect(await bringIn("review")).toMatchObject({ failed: [] });
    expect(appSkills().map(({ name, description }) => [name, description])).toEqual([["review", "One way."], ["review-codex", "Another way."], ["review-codex-2", "A third way."]]);
    expect(await importable()).toEqual([]);
    expect(await updates()).toEqual({});
  });
});

describe("an imported skill whose original changed", () => {
  beforeEach(async () => {
    put(".claude/skills/pdf/SKILL.md", skillMd("pdf", "Reads PDFs."));
    put(".claude/skills/pdf/notes.md", "Old notes.\n");
    await bringIn("pdf");
  });
  const description = () => appSkill("pdf")!.description;

  it("takes the original's text and files, and Undo puts the earlier ones back", async () => {
    const before = appSkill("pdf")!;
    put(".claude/skills/pdf/notes.md", "New notes.\n");
    expect(await updates()).toEqual({ pdf: { app: "claudeCode", changedHere: false } });
    expect(await imports().update(before.id)).toMatchObject({ id: before.id, name: "pdf" });
    expect(appSkillText("pdf")!.files).toMatchObject([{ path: "notes.md", content: "New notes.\n" }]);
    expect(await updates()).toEqual({});
    putBackAppSkill(before.id, before.revision, appSkill("pdf")!);
    expect(appSkillText("pdf")!.files).toMatchObject([{ content: "Old notes.\n" }]);
    expect(await updates()).toEqual({ pdf: { app: "claudeCode", changedHere: false } });
  });

  it("asks first when it was changed in the app too, and says nothing when only the app's text changed", async () => {
    const { id } = replaceAppSkill(appSkill("pdf")!.id, { skillMd: skillMd("pdf", "Our own words."), files: [] }) as { id: string };
    expect(await updates()).toEqual({});
    put(".claude/skills/pdf/SKILL.md", skillMd("pdf", "Reads and fills in PDFs."));
    expect(await updates()).toEqual({ pdf: { app: "claudeCode", changedHere: true } });
    expect(await imports().update(id)).toMatchObject({ changedHere: true, error: expect.stringContaining("changed in the app") });
    expect(description()).toBe("Our own words.");
    expect(await imports().update(id, true)).toMatchObject({ description: "Reads and fills in PDFs." });
    expect(await updates()).toEqual({});
  });

  it("follows each folder that holds it, and an original that stayed the same is no news after another one changed", async () => {
    removeAppSkill(appSkill("pdf")!.id);
    put(".codex/skills/pdf/SKILL.md", skillMd("pdf", "Reads PDFs."));
    put(".codex/skills/pdf/notes.md", "Old notes.\n");
    await bringIn("pdf");
    put(".codex/skills/pdf/SKILL.md", skillMd("pdf", "Codex reads PDFs."));
    expect(await updates()).toEqual({ pdf: { app: "codex", changedHere: false } });
    await imports().update(appSkill("pdf")!.id);
    expect(description()).toBe("Codex reads PDFs.");
    expect([await updates(), await importable()]).toEqual([{}, []]);
    put(".claude/skills/pdf/SKILL.md", skillMd("pdf", "Claude reads PDFs."));
    expect(await updates()).toEqual({ pdf: { app: "claudeCode", changedHere: false } });
  });

  it("is known without waiting for another device, from the last look at the originals", async () => {
    let answer = (_answer: any) => {}, giveUp = () => {};
    const link: SkillImportDeps["link"] = { ...aloneLink, devices: () => [{ id: "desk", name: "Desk", alwaysOn: false, online: true, self: false }],
      call: () => new Promise((resolve, reject) => { answer = resolve; giveUp = reject; }) };
    const linked = createSkillImport({ link, machine: () => ({ ...thisMachine(), home, env: {} }) });
    const text = { skillMd: skillMd("travel"), files: [] };
    addAppSkill({ text, source: "test", nameSuffix: "test", origins: [{ device: "desk", app: "codex", path: ".codex/skills/travel" }] });
    const travel = appSkill("travel")!.id, newer = "a".repeat(64);

    const looking = linked.updates();
    expect(linked.knownUpdates()).toEqual(new Map());
    answer({ revisions: [newer] });
    const news = new Map([[travel, { app: "codex", changedHere: false }]]);
    expect(await looking).toEqual(news);
    const again = linked.updates();
    expect(linked.knownUpdates(), "while the device is asked again").toEqual(news);
    giveUp();
    expect(await again, "when it does not answer this time").toEqual(news);
    replaceAppSkill(travel, { skillMd: skillMd("travel", "Plans trips."), files: [] }, { origins: [{ device: "desk", app: "codex", path: ".codex/skills/travel" }] });
    expect(linked.knownUpdates(), "once the newer text is in").toEqual(new Map());
  });

  it("stays as it is when the original is gone", async () => {
    rmSync(at(".claude/skills/pdf"), { recursive: true });
    expect(await updates()).toEqual({});
    expect(await imports().update(appSkill("pdf")!.id)).toMatchObject({ error: expect.stringContaining("can't be read") });
    expect(description()).toBe("Reads PDFs.");
  });
});

it("a skill from a folder in a bot's workspace follows that folder", async () => {
  const path = "workspaces/quill/skills/minutes", folder = join(DATA_DIR, path);
  mkdirSync(folder, { recursive: true });
  try {
    addAppSkill({ text: { skillMd: skillMd("minutes"), files: [] }, source: "folder", nameSuffix: "Quill", origins: [{ device: aloneLink.id, app: "folder", path }] });
    writeFileSync(join(folder, "SKILL.md"), skillMd("minutes", "Writes better minutes."));
    expect(await updates()).toEqual({ minutes: { app: "folder", changedHere: false } });
    await imports().update(appSkill("minutes")!.id);
    expect(appSkill("minutes")!.description).toBe("Writes better minutes.");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
