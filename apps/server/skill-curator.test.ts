import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { createSkillCurator, skillsReadInTurn, STALE_AFTER_MS } from "./skill-curator.ts";

const DAY = 24 * 60 * 60_000;

describe("how often a skill is used", () => {
  let dir: string;
  let clock: number;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "tako-skill-curator-"));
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
