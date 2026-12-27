import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it } from "vite-plus/test";

import { codexSkillsOff } from "./codex-skills.ts";

const pathsOff = (...given: Parameters<typeof codexSkillsOff>) => codexSkillsOff(...given).skills?.config.map(({ path, enabled }) => (enabled ? "on" : path)) ?? [];

function home(...skills: string[]) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "codex-skills-")));
  const put = (path: string) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), "---\nname: x\ndescription: X.\n---\n");
    return join(folder, path);
  };
  skills.forEach(put);
  return { folder, put };
}

it("names every skill Codex would find in the person's own folders, and the project's that are off", () => {
  const { folder, put } = home(".codex/skills/review/SKILL.md", ".codex/skills/team/a/b/SKILL.md", ".codex/skills/.system/builtin/SKILL.md", ".agents/skills/pdf/SKILL.md", ".codex/skills/review/notes.md");
  const on = put("work/.agents/skills/on/SKILL.md"), off = put("work/.agents/skills/off/SKILL.md");
  expect(pathsOff({ HOME: folder }, { projectSkills: [{ name: "on", file: on, on: true }, { name: "off", file: off, on: false }] }))
    .toEqual([".agents/skills/pdf/SKILL.md", ".codex/skills/review/SKILL.md", ".codex/skills/team/a/b/SKILL.md", "work/.agents/skills/off/SKILL.md"].map((path) => join(folder, path)));
});

it("leaves the person's own on for a thread with the engine's own setup, all but the ones only the person starts", () => {
  const { folder, put } = home(".codex/skills/review/SKILL.md", ".agents/skills/pdf/SKILL.md");
  const personOnly = put(".codex/skills/deploy/SKILL.md");
  writeFileSync(personOnly, "---\nname: deploy\ndescription: X.\ndisable-model-invocation: true\n---\n");
  expect(pathsOff({ HOME: folder }, { ownEngineSetup: true })).toEqual([personOnly]);
});

it("leaves the person's own on for a bot's chat while its switch is on, and names one that came in since once it is off", () => {
  const { folder, put } = home(".codex/skills/review/SKILL.md");
  expect(pathsOff({ HOME: folder }, { engineSkills: true })).toEqual([]);
  const later = put(".agents/skills/later/SKILL.md");
  expect(pathsOff({ HOME: folder }, { engineSkills: true })).toEqual([]);
  expect(pathsOff({ HOME: folder }, { engineSkills: false })).toEqual([later, join(folder, ".codex/skills/review/SKILL.md")]);
});

it("keeps a skill off whose file cannot be read, beside the ones only the person starts", () => {
  const { folder, put } = home();
  mkdirSync(join(folder, ".codex/skills/broken/SKILL.md"), { recursive: true });
  const personOnly = put(".codex/skills/deploy/SKILL.md");
  writeFileSync(personOnly, "---\nname: deploy\ndescription: X.\ndisable-model-invocation: true\n---\n");
  expect(pathsOff({ HOME: folder }, { ownEngineSetup: true })).toEqual([join(folder, ".codex/skills/broken/SKILL.md"), personOnly]);
});

it.skipIf(process.platform === "win32")("finds the skills beside a link that leads nowhere but to itself", () => {
  const { folder, put } = home();
  const review = put(".codex/skills/review/SKILL.md");
  const loop = join(folder, ".codex/skills/a-loop");
  symlinkSync(loop, loop);
  expect(pathsOff({ HOME: folder })).toEqual([review]);
});

it("looks in the Codex home the run has, and finds nothing where there are no skills", () => {
  const { folder } = home(".codex/skills/review/SKILL.md", "other/skills/plan/SKILL.md");
  expect(pathsOff({ HOME: folder, CODEX_HOME: join(folder, "other") })).toEqual([join(folder, "other/skills/plan/SKILL.md")]);
  expect(pathsOff({ HOME: join(folder, "nobody") })).toEqual([]);
});

it.skipIf(process.platform === "win32")("follows links, also ones that lead back to themselves", () => {
  const { folder, put } = home(".codex/skills/review/SKILL.md");
  const elsewhere = put("dotfiles/linked/SKILL.md");
  symlinkSync(join(folder, "dotfiles", "linked"), join(folder, ".codex", "skills", "linked"));
  symlinkSync(join(folder, ".codex", "skills"), join(folder, ".codex", "skills", "loop"));
  expect(pathsOff({ HOME: folder })).toEqual([join(folder, ".codex/skills/review/SKILL.md"), elsewhere]);
});

it("passes over a project's switched-off skill that is gone by the time the turn starts", () => {
  const { folder, put } = home();
  const off = put("work/.agents/skills/off/SKILL.md");
  expect(pathsOff({ HOME: folder }, { projectSkills: [{ name: "gone", file: join(folder, "work/.agents/skills/gone/SKILL.md"), on: false }, { name: "off", file: off, on: false }] })).toEqual([off]);
});

it.skipIf(process.platform === "win32")("keeps a project's switched-off skill off when its file is there but cannot be resolved", () => {
  const { folder } = home();
  const off = join(folder, "SKILL.md");
  symlinkSync(off, off);
  expect(pathsOff({ HOME: folder }, { projectSkills: [{ name: "off", file: off, on: false }] })).toEqual([off]);
});
