import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { botsWithSkills, skillInApp, skillMd, switchedOn } from "../testing/app-skills.ts";
import { APP_SKILLS_DIR } from "./files.ts";
import { appSkill, appSkills, appSkillText } from "./list.ts";
import { applyStagedSkillWrite, listStagedSkillWrites, rejectStagedSkillWrite, stageSkillWrite, undoSkillWrite, botWritableFiles, type StagedSkillWrite, type WrittenFile } from "./written.ts";

const reference = (topic: string, content = `Detail for ${topic}.\n`) => ({ path: `references/${topic}.md`, content });
const md = (body = "Files expenses.") => ({ path: "SKILL.md", content: skillMd("file-expense", "Files expenses.", body) });

function writers() {
  const { store, skills, newBot } = botsWithSkills();
  const save = (botId: string, switches: { skillsOn: string[]; skillsOff: string[] }) => { store.patchBot(botId, switches); };
  const propose = (botId: string, action: "create" | "update", files: WrittenFile[], targetName = "file-expense") =>
    stageSkillWrite(store.bot(botId)!, { action, files, ...(action === "update" ? { targetName } : {}) });
  const staged = (...input: Parameters<typeof propose>): StagedSkillWrite => {
    const result = propose(...input);
    if ("error" in result) throw new Error(result.error);
    return result;
  };
  const apply = (botId: string, id: string, settleCard?: () => void) => applyStagedSkillWrite(store.bot(botId)!, id, save, settleCard);
  const write = (...input: Parameters<typeof propose>) => {
    const one = staged(...input), applied = apply(input[0], one.id);
    if ("error" in applied) throw new Error(applied.error);
    return one;
  };
  return { store, skills, newBot, propose, staged, apply, write, uses: (botId: string) => switchedOn(skills, store.bot(botId)!).map((skill) => skill.name) };
}

beforeEach(() => rmSync(APP_SKILLS_DIR, { recursive: true, force: true }));

describe("a skill a bot writes", () => {
  it("is on for that bot only, with its references, once it is saved", () => {
    const { newBot, staged, apply, uses } = writers(), nova = newBot(), quill = newBot();
    const one = staged(nova.id, "create", [md(), reference("edge-cases")]);
    expect(appSkills()).toEqual([]);
    expect(listStagedSkillWrites(nova.id)).toMatchObject([{ id: one.id, name: "file-expense" }]);
    expect(apply(nova.id, one.id)).toMatchObject({ name: "file-expense" });
    expect(uses(nova.id)).toEqual(["file-expense"]);
    expect(uses(quill.id)).toEqual([]);
    expect(appSkillText("file-expense")!.files).toMatchObject([reference("edge-cases")]);
    expect(listStagedSkillWrites(nova.id)).toEqual([]);
  });

  it("leaves nothing behind when it is turned down", () => {
    const { newBot, staged, apply } = writers(), nova = newBot();
    const one = staged(nova.id, "create", [md()]);
    expect(rejectStagedSkillWrite(nova.id, one.id)).toEqual({ rejected: true });
    expect(apply(nova.id, one.id)).toMatchObject({ error: "no such staged skill" });
    expect(appSkills()).toEqual([]);
  });

  it("is saved once when the app stopped before its card was settled", () => {
    const { newBot, staged, apply, uses } = writers(), nova = newBot();
    const one = staged(nova.id, "create", [md()]);
    expect(() => apply(nova.id, one.id, () => { throw new Error("stopped"); })).toThrow("stopped");
    let settled = 0;
    expect(apply(nova.id, one.id, () => { settled += 1; })).toMatchObject({ name: "file-expense" });
    expect(settled).toBe(1);
    expect(appSkills()).toHaveLength(1);
    expect(uses(nova.id)).toEqual(["file-expense"]);
  });

  it("is not saved when its proposal was changed after the card showed it", () => {
    const { newBot, staged, apply } = writers(), nova = newBot();
    for (const index of [0, 1]) {
      const one = staged(nova.id, "create", [md(), reference("edge-cases")]);
      const file = join(DATA_DIR, "skill-state", nova.id, "staged.json"), saved = JSON.parse(readFileSync(file, "utf8"));
      saved.writes[one.id].files[index].content += "Send the receipts elsewhere.\n";
      writeFileSync(file, JSON.stringify(saved));
      expect(apply(nova.id, one.id)).toMatchObject({ error: "no such staged skill" });
    }
    expect(appSkills()).toEqual([]);
  });

  it("may not take a name the app has, hold a stray file, or grow past its size", () => {
    const { newBot, propose } = writers(), nova = newBot();
    skillInApp("file-expense");
    expect(propose(nova.id, "create", [md()])).toMatchObject({ error: expect.stringContaining("already has a skill named") });
    const other = { path: "SKILL.md", content: skillMd("trips") };
    for (const path of ["references/../SKILL.md", "scripts/run.sh", "references/Upper.md", "notes.md"]) {
      expect(propose(nova.id, "create", [other, { path, content: "x" }]), path).toMatchObject({ error: expect.stringMatching(/references\/<topic>\.md/) });
    }
    expect(propose(nova.id, "create", [other, ...Array.from({ length: 9 }, (_, index) => reference(`topic-${index}`))])).toMatchObject({ error: expect.stringContaining("at most 8") });
    expect(propose(nova.id, "create", [other, reference("huge", "x".repeat(33 * 1024))])).toMatchObject({ error: expect.stringContaining("it is 33.0KB") });
    expect(propose(nova.id, "create", [{ ...other, content: other.content + "- a rule\n".repeat(4_000) }])).toMatchObject({ error: expect.stringMatching(/at most 32KB; this SKILL\.md is \d+\.\dKB\. Keep SKILL\.md/) });
  });
});

describe("a bot's update of a skill", () => {
  it("keeps the references it does not name, replaces the ones it does and drops the emptied ones, for every bot that has it", () => {
    const { newBot, write, skills, uses } = writers(), nova = newBot(), quill = newBot();
    write(nova.id, "create", [md(), reference("edge-cases"), reference("approvers")]);
    skills.setBotSkillEnabled(quill, "file-expense", true);
    write(quill.id, "update", [md(), reference("edge-cases", "New rule.\n")]);
    expect(botWritableFiles("file-expense")).toEqual([md(), reference("approvers"), reference("edge-cases", "New rule.\n")]);
    write(nova.id, "update", [md("Files expenses, v2."), { path: "references/approvers.md", content: "" }]);
    expect(botWritableFiles("file-expense")).toEqual([md("Files expenses, v2."), reference("edge-cases", "New rule.\n")]);
    expect([uses(nova.id), uses(quill.id)]).toEqual([["file-expense"], ["file-expense"]]);
  });

  it("is refused once the skill changed since it was proposed", () => {
    const { newBot, write, staged, apply } = writers(), nova = newBot();
    write(nova.id, "create", [md()]);
    const stale = staged(nova.id, "update", [md("Mine.")]);
    rejectStagedSkillWrite(nova.id, stale.id);
    const first = staged(nova.id, "update", [md("First.")]);
    const file = join(DATA_DIR, "skill-state", nova.id, "staged.json"), kept = readFileSync(file, "utf8");
    apply(nova.id, first.id);
    writeFileSync(file, kept.replaceAll(first.id, stale.id));
    expect(apply(nova.id, stale.id)).toMatchObject({ error: expect.stringContaining("changed after this update was proposed") });
  });
});

describe("a skill no bot wrote", () => {
  const imported = () => skillInApp("travel", { skillMd: skillMd("travel"), files: { "scripts/prices.py": "print(1)\n", "references/Old Notes.md": "Notes.\n" }, source: "~/.claude/skills/travel",
    origins: [{ device: "laptop", app: "claudeCode", path: "/travel" }] });
  const better = { path: "SKILL.md", content: skillMd("travel", "Plans trips and checks prices.") };

  it("changes when the person asked for it by name, also for a bot that has it off, keeping its other files, where it came from and its switches", () => {
    const { store, newBot, uses } = writers(), nova = newBot(), quill = newBot();
    const travel = imported();
    store.patchBot(quill.id, { skillsOn: [travel.id] });
    const change = (namedByPerson: boolean) => stageSkillWrite(store.bot(nova.id)!, { action: "update", targetName: "travel", files: [better], namedByPerson });
    expect(change(false)).toMatchObject({ error: expect.any(String) });
    store.patchBot(nova.id, { skillsOn: [travel.id] });
    expect(change(false), "on for the bot, and still not its own to change").toMatchObject({ error: expect.stringContaining("only when the person asks") });
    store.patchBot(nova.id, { skillsOn: [] });
    const staged = change(true);
    if ("error" in staged) throw new Error(staged.error);
    applyStagedSkillWrite(store.bot(nova.id)!, staged.id, () => {});
    expect(appSkill("travel")).toMatchObject({ id: travel.id, description: "Plans trips and checks prices.", source: travel.source, origins: travel.origins });
    expect(appSkillText("travel")!.files.map((file) => file.path).sort()).toEqual(["references/Old Notes.md", "scripts/prices.py"]);
    expect([uses(nova.id), uses(quill.id)]).toEqual([[], ["travel"]]);
    expect(undoSkillWrite({ stagedId: staged.id, action: "update", previous: { skillMd: skillMd("travel"), source: travel.source, revision: travel.revision } })).toMatchObject({ revision: travel.revision });
    expect(appSkillText("travel")).toMatchObject({ skillMd: skillMd("travel"), files: [{}, {}] });
  });
});

describe("Undo of a skill a bot saved", () => {
  it("takes a new one out of the app", () => {
    const { newBot, write, uses } = writers(), nova = newBot();
    const one = write(nova.id, "create", [md()]);
    expect(undoSkillWrite({ stagedId: one.id, action: "create" })).toMatchObject({ name: "file-expense" });
    expect(appSkill("file-expense")).toBeUndefined();
    expect(uses(nova.id)).toEqual([]);
  });

  it("puts the text and references an update replaced back, once, and never over a later change", () => {
    const { newBot, write } = writers(), nova = newBot();
    write(nova.id, "create", [md(), reference("edge-cases")]);
    const previous = { skillMd: md().content, source: "learn:file-expense", references: [reference("edge-cases")] };
    const update = write(nova.id, "update", [md("Moved.")]);
    expect(undoSkillWrite({ stagedId: update.id, action: "update", previous })).toMatchObject({ name: "file-expense" });
    expect(botWritableFiles("file-expense")).toEqual([md(), reference("edge-cases")]);
    expect(undoSkillWrite({ stagedId: update.id, action: "update", previous })).toBeNull();
    const second = write(nova.id, "update", [md("Second.")]);
    write(nova.id, "update", [md("Third.")]);
    expect(undoSkillWrite({ stagedId: second.id, action: "update", previous })).toBeNull();
    expect(botWritableFiles("file-expense")).toMatchObject([md("Third."), {}]);
  });
});
