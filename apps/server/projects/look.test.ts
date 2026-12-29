import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, expect, it, vi } from "vite-plus/test";

import { removeTempDir } from "../testing/cleanup.ts";
import { createProjectLook } from "./look.ts";
import { createProjects } from "./projects.ts";

const base = realpathSync.native(mkdtempSync(join(tmpdir(), "tako-look-")));
let home = "", round = 0;
beforeEach(() => {
  home = folderAt(base, String(++round));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("CODEX_HOME", join(home, ".codex"));
});
afterAll(() => {
  vi.unstubAllEnvs();
  removeTempDir(base);
});

function folderAt(...parts: string[]): string {
  const path = join(...parts);
  mkdirSync(path, { recursive: true });
  return path;
}
const folder = (...parts: string[]) => folderAt(home, ...parts);
const repository = (...parts: string[]) => {
  const path = folder(...parts);
  execFileSync("git", ["-C", path, "init", "-q"], { stdio: "pipe" });
  return path;
};
function lookHere() {
  const link = { id: "here", devices: () => [], handle: () => {}, call: () => Promise.reject(new Error("no other computer here")) };
  const projects = createProjects({ dataDir: folder(".tako"), changed: () => {}, link });
  return { projects, look: createProjectLook({ projects, link }) };
}
function chat(path: string, cwd: string, minutesAgo: number): void {
  const file = join(home, path), at = new Date(Date.now() - minutesAgo * 60_000);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ type: "start" })}\n${JSON.stringify({ payload: { cwd } })}\n`);
  utimesSync(file, at, at);
  utimesSync(dirname(file), at, at);
}

it("lists the folders in a folder by name, without files and hidden ones", async () => {
  for (const name of ["scripts", "Apps", "docs", ".git"]) folder("garden", name);
  writeFileSync(join(home, "garden", "readme.md"), "");
  const { folders } = await lookHere().look.on("here", { at: "folders", path: join(home, "garden") });
  expect(folders).toEqual(["Apps", "docs", "scripts"].map((name) => ({ name, path: join(home, "garden", name) })));
});

it("finds folders anywhere in Home by a part of their name, repositories first", async () => {
  const notes = folder("har-notes"), deep = repository("work", "clients", "harbor"), old = repository("backup", "old-harbor");
  folder("work", "node_modules", "harbor");
  folder("work", "clients", "harbor", "harbor-inside");
  const { folders } = await lookHere().look.on("here", { at: "search", words: "HAR" });
  expect(folders?.map(({ path }) => path)).toEqual([deep, old, notes]);
});

it("shows the folders last worked in with Claude Code or Codex, newest first, until they are projects", async () => {
  const garden = repository("garden"), notes = folder("notes");
  chat(".claude/projects/garden/a.jsonl", folder("garden", "beds"), 30);
  chat(".claude/projects/home/a.jsonl", home, 1);
  chat(".claude/projects/gone/a.jsonl", join(home, "gone"), 2);
  chat(".codex/sessions/2026/12/29/a.jsonl", notes, 5);
  const { look, projects } = lookHere();
  const recent = async () => (await look.recentEverywhere()).recent?.map(({ path, deviceId }) => [path, deviceId]);
  expect(await recent()).toEqual([[notes, "here"], [garden, "here"]]);
  await projects.add({ path: notes });
  expect(await recent()).toEqual([[garden, "here"]]);
});

it("says why a folder can't be read", async () => {
  expect((await lookHere().look.on("here", { at: "folders", path: join(home, "nowhere") })).error).toContain("nowhere");
});
