import { describe, expect, it } from "vite-plus/test";

import { TEST_PARTS, testPartsBeside, whetherClockStartsPass, whetherComparedAppChanged, whetherPassIsDue, whyNotReleased } from "./browser-pass.mjs";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const run = (hours: number, conclusion: string | null, commit = "older", branch = "main") =>
  ({ commit, branch, status: conclusion ? "completed" : "in_progress", conclusion, created: hoursAgo(hours) });
const changed = () => true;
const same = () => false;

describe("did the app change between two commits GitHub compared", () => {
  const appChanged = (files: string[][], status = "ahead") => whetherComparedAppChanged({ status, files });

  it.each(["apps/web/src/main.tsx", "package.json", ".github/workflows/main.yml", ".github/actions/install/action.yml"])("counts %s", (file) => {
    expect(appChanged([["AGENTS.md"], [file]])).toBe(true);
  });

  it.each(["AGENTS.md", ".github/workflows/check.yml", "package.json.md", "apps-notes/one.md", "notes/apps/one.md"])("leaves out %s", (file) => {
    expect(appChanged([[file]])).toBe(false);
  });

  it("counts a file that moved into the app or out of it", () => {
    expect(appChanged([["scripts/one.mjs", "notes/one.mjs"]])).toBe(true);
    expect(appChanged([["notes/one.mjs", "scripts/one.mjs"]])).toBe(true);
  });

  it("finds no change between a commit and itself", () => {
    expect(appChanged([], "identical")).toBe(false);
  });

  it("counts the app as changed when GitHub's list stops at its limit of 300 files", () => {
    const outside = (count: number) => Array.from({ length: count }, (_, index) => [`notes/${index}.md`]);
    expect(appChanged(outside(299))).toBe(false);
    expect(appChanged(outside(300))).toBe(true);
  });

  it.each(["diverged", "behind"])("counts the app as changed when the older commit is not part of the newer one's history (%s)", (status) => {
    expect(appChanged([], status)).toBe(true);
  });
});

describe("is a browser pass due", () => {
  const isDue = (passes: ReturnType<typeof run>[], appChangedSince: (commit: string) => boolean) =>
    whetherPassIsDue({ passes, appChangedSince, now: NOW }).isDue;

  it("starts one when the app changed since a green pass from 7 hours ago", () => {
    expect(isDue([run(7, "success")], changed)).toBe(true);
  });

  it("starts none while the app is the same as in the last green pass", () => {
    expect(isDue([run(7, "success")], same)).toBe(false);
  });

  it.each(["success", "failure", null])("starts none within 6 hours of a pass, however that one ended (%s)", (conclusion) => {
    expect(isDue([run(5, conclusion), run(20, "success")], changed)).toBe(false);
  });

  it("compares with the last green pass, not with a red one after it", () => {
    const passes = [run(7, "failure", "red"), run(14, "success", "green")];
    expect(isDue(passes, (commit) => commit === "green")).toBe(true);
    expect(isDue(passes, (commit) => commit === "red")).toBe(false);
  });

  it("starts one when no pass was green yet", () => {
    expect(isDue([], same)).toBe(true);
    expect(isDue([run(7, "failure")], same)).toBe(true);
  });

  it("does not count a pass on another branch", () => {
    expect(isDue([run(1, "success", "elsewhere", "check/one"), run(7, "success")], changed)).toBe(true);
  });
});

describe("does the clock start a pass", () => {
  const starts = (mainRuns: ReturnType<typeof run>[], passes = [run(7, "success")]) =>
    whetherClockStartsPass({ mainRuns, passes, appChangedSince: changed, now: NOW }).isDue;

  it("starts a due pass while main is quiet", () => {
    expect(starts([run(1, "success"), run(2, "failure")])).toBe(true);
  });

  it("starts nothing while a run of main is running or waiting", () => {
    expect(starts([run(0, null), run(1, "success")])).toBe(false);
    expect(starts([{ ...run(0, null), status: "pending" }])).toBe(false);
  });

  it("does not wait for a run on another branch", () => {
    expect(starts([run(0, null, "elsewhere", "check/one")])).toBe(true);
  });

  it("starts nothing on a quiet main when no pass is due", () => {
    expect(starts([run(1, "success")], [run(5, "failure")])).toBe(false);
  });
});

describe("how many test parts main takes", () => {
  const partsBeside = (passes: ReturnType<typeof run>[], isPassDue = false) => testPartsBeside({ passes, isPassDue });

  it("takes fewer while a pass runs or waits, on any branch", () => {
    expect(partsBeside([run(1, "success"), run(9, "failure")])).toBe(TEST_PARTS.alone);
    expect(partsBeside([run(0, null, "elsewhere", "check/one"), run(9, "success")])).toBe(TEST_PARTS.besideAPass);
    expect(partsBeside([{ ...run(0, null), status: "queued" }])).toBe(TEST_PARTS.besideAPass);
  });

  it("takes fewer in the run that starts the pass", () => {
    expect(partsBeside([run(9, "success")], true)).toBe(TEST_PARTS.besideAPass);
  });
});

describe("may this commit be released", () => {
  const history = ["first", "second", "third"];
  const why = (mainRuns: ReturnType<typeof run>[], passes: ReturnType<typeof run>[], appChangedAt: string[] = []) => whyNotReleased({
    commit: "third", mainRuns, passes,
    isInHistory: (commit: string) => history.includes(commit),
    appChangedSince: (commit: string) => history.slice(history.indexOf(commit) + 1).some((later) => appChangedAt.includes(later)),
  });

  it("releases when both are green on it", () => {
    expect(why([run(1, "success", "third")], [run(1, "success", "third")], ["third"])).toBeNull();
  });

  it("releases a commit after the green ones when it leaves the app alone", () => {
    expect(why([run(1, "success", "second")], [run(9, "success", "first")])).toBeNull();
  });

  it("refuses without a green pass, and says how to start one", () => {
    const said = why([run(1, "success", "third")], [run(1, "failure", "third")]);
    expect(said).toContain("The browser pass (browser.yml): never green");
    expect(said).toContain("gh workflow run browser.yml --ref main -R hoangvu12/tako");
    expect(said).not.toContain("main.yml");
  });

  it("refuses when the app changed after the last green pass, and names that pass's commit", () => {
    expect(why([run(1, "success", "third")], [run(9, "success", "first")], ["second"])).toContain("last green on first");
  });

  it("refuses when only the pass is green", () => {
    const said = why([run(9, "success", "first")], [run(1, "success", "third")], ["third"]);
    expect(said).toContain("The full run after a merge (main.yml): last green on first");
    expect(said).not.toContain("browser.yml");
  });

  it("does not count a green run of a commit that is not part of the release", () => {
    expect(why([run(1, "success", "third")], [run(0, "success", "fourth"), run(1, "success", "second", "check/one")])).toContain("never green");
  });
});
