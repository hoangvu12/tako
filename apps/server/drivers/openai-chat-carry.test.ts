import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { RESUME_CAUSE, RESUME_OPENS, TAKEOVER_CAUSE } from "../limit-resume.ts";
import { createCarriedWork, sharedCarriedWork } from "./openai-chat-carry.ts";

describe("sharedCarriedWork", () => {
  it("is one store per file, so a backup engine takes the steps another engine kept", () => {
    const dir = mkdtempSync(join(tmpdir(), "tako-carry-"));
    try {
      const file = join(dir, "limit-carried-steps.json");
      sharedCarriedWork(file).keep("t", [{ role: "assistant", content: null }]);
      expect(sharedCarriedWork(file).take("t", `${RESUME_OPENS}Claude Code${TAKEOVER_CAUSE} Carry on.]`)).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("createCarriedWork", () => {
  const resume = `${RESUME_OPENS}OpenRouter${RESUME_CAUSE} Read the conversation.]`;
  const step = [{ role: "assistant" as const, content: null }];
  it("hands the steps only to the limit hold's resume, once, and drops them after a week and a day", () => {
    let now = 0;
    const work = createCarriedWork({ now: () => now });
    work.keep("t", step);
    expect(work.take("t", resume)).toHaveLength(1);
    expect(work.take("t", resume)).toEqual([]);
    work.keep("t", step);
    now = 9 * 24 * 60 * 60_000;
    expect(work.take("t", resume)).toEqual([]);
  });
  it("clears them on any other turn there, so they never reach a later, unrelated one", () => {
    const work = createCarriedWork();
    work.keep("t", step);
    expect(work.take("t", "thanks, the backup finished it")).toEqual([]);
    expect(work.take("t", resume)).toEqual([]);
    expect(work.take("other", resume)).toEqual([]);
  });
  it("hands them to the person's own next turn once their message ended the wait, a restart in between included", () => {
    const dir = mkdtempSync(join(tmpdir(), "tako-carry-"));
    try {
      const file = join(dir, "limit-carried-steps.json");
      const work = createCarriedWork({ file });
      work.keep("t", step);
      work.forNextTurn("t");
      work.forNextTurn("none");
      expect(createCarriedWork({ file }).take("t", "also rename the folder")).toEqual(step);
      work.keep("u", step);
      work.forNextTurn("u");
      expect(work.take("u", "also rename the folder")).toEqual(step);
      expect(work.take("u", resume)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("keeps them across a restart in its file, which holds nothing once they are used", () => {
    const dir = mkdtempSync(join(tmpdir(), "tako-carry-"));
    try {
      const file = join(dir, "limit-carried-steps.json");
      createCarriedWork({ file }).keep("t", step);
      const again = createCarriedWork({ file });
      expect(again.take("t", resume)).toEqual(step);
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({});
      if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
