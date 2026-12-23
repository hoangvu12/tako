import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { createSkillCurator, skillsReadInTurn, STALE_AFTER_MS, withUsage } from "./skill-curator.ts";

const DAY = 24 * 60 * 60_000;

describe("how often a skill is used", () => {
  let dir: string;
  let clock: number;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "dusk-skill-curator-"));
    clock = 1_000 * DAY;
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const statePath = () => join(dir, "curator.json");
  const curator = () => createSkillCurator({ statePath: statePath(), now: () => clock });

  it("counts uses across a restart, and a rewrite keeps the count", () => {
    const first = curator();
    first.written("bot", "weekly-report");
    first.used("bot", ["weekly-report"]);
    first.used("bot", ["weekly-report"]);
    first.written("bot", "weekly-report");
    expect(curator().usage("bot").get("weekly-report")).toEqual({ uses: 2, usedAt: clock });
  });

  it("calls a skill stale once it sat idle for two weeks, until it is used or rewritten", () => {
    const c = curator();
    for (const name of ["a", "b", "c"]) c.written("bot", name);
    clock += STALE_AFTER_MS - 1;
    expect(c.stale("bot")).toEqual(new Set());
    clock += 1;
    expect(c.stale("bot")).toEqual(new Set(["a", "b", "c"]));
    c.used("bot", ["a"]);
    c.written("bot", "b");
    expect(c.stale("bot")).toEqual(new Set(["c"]));
  });

  it("still says a skill an older version switched off for being unused is archived, until it is switched on again", () => {
    writeFileSync(statePath(), JSON.stringify({ version: 2, bots: { bot: { old: { seenAt: clock, usedAt: clock, archivedAt: clock, pinned: true } } } }));
    const c = curator();
    expect(withUsage({ enabled: false }, c.usage("bot").get("old"))).toEqual({ enabled: false, uses: 1, lastUsedAt: clock, archived: true });
    c.restore("bot", "old");
    expect(withUsage({ enabled: false }, curator().usage("bot").get("old"))).toEqual({ enabled: false, uses: 1, lastUsedAt: clock });
  });

  it("starts a new skill from nothing when one of the same name was removed", () => {
    const c = curator();
    c.used("bot", ["notes"]);
    c.forget("bot", "notes");
    c.written("bot", "notes");
    expect(curator().usage("bot").get("notes")).toEqual({ uses: 0 });
  });

  it("counts a skill as used when a tool read its SKILL.md or the person called it", () => {
    const messages = [
      { role: "user", kind: "text", text: "do the /weekly-report please" },
      { role: "bot", kind: "activity", turnId: "t1", tool: { name: "Read", input: "/data/bot/skills/invoice-export/SKILL.md" } },
      { role: "bot", kind: "text", turnId: "t1", text: "Done" },
    ];
    expect(skillsReadInTurn(messages, "t1", ["weekly-report", "invoice-export", "weekly"])).toEqual(["weekly-report", "invoice-export"]);
    expect(skillsReadInTurn(messages, "t2", ["invoice-export"])).toEqual([]);
    const viaTool = [{ role: "bot", kind: "activity", turnId: "t3", tool: { name: "agents_read_skill", input: '{ "name": "weekly-report" }' } }];
    expect(skillsReadInTurn(viaTool, "t3", ["weekly-report", "weekly"])).toEqual(["weekly-report"]);
  });
});
