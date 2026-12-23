import { describe, expect, it } from "vite-plus/test";
import { foldRows, type Fold } from "./fold-tree";

interface Node { id: string; runningInBranch: boolean; children: Node[] }
const going = (id: string, children: Node[] = []): Node => ({ id, runningInBranch: true, children });
const done = (id: string, children: Node[] = []): Node => ({ id, runningInBranch: false, children });
const many = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => done(`${prefix}${index + 1}`));

const fold = (given: { branches?: Record<string, boolean>; shown?: Record<string, number>; held?: string[] } = {}): Fold => ({
  openedByHand: new Map(Object.entries(given.branches ?? {})),
  finishedShownByLevel: new Map(Object.entries(given.shown ?? {})),
  endedInPlace: new Set(given.held ?? []),
});

const drawn = (roots: Node[], given?: Parameters<typeof fold>[0]) => foldRows(roots, "top", fold(given)).map((row) => {
  const indent = "  ".repeat(row.depth);
  if (row.kind === "node") return `${indent}${row.node.id}${row.branch ? ` (${row.branch.count}, ${row.branch.open ? "open" : "folded"})` : ""}`;
  const buttons = row.shown ? [row.nextPageSize ? `show ${row.nextPageSize} more` : "", row.canHide ? "hide finished" : ""].filter(Boolean).join(", ") : `show ${row.finished} finished`;
  return `${indent}[${buttons}]`;
});

describe("a tree that folds", () => {
  const research = going("research", [going("codex"), going("gemini"), done("cline"), done("zed")]);
  const list = [done("old1"), done("old2"), research, ...many("late", 6)];

  it("shows what is going at every level, opens the branch down to it, and counts each level's own finished ones behind a button", () => {
    expect(drawn(list)).toEqual([
      "research (4, open)",
      "  codex",
      "  gemini",
      "  [show 2 finished]",
      "[show 8 finished]",
    ]);
  });

  it("adds one level's finished ones when asked, newest first, and leaves the other levels as they were", () => {
    expect(drawn(list, { shown: { research: 5 } })).toEqual([
      "research (4, open)",
      "  codex",
      "  gemini",
      "  zed",
      "  cline",
      "  [hide finished]",
      "[show 8 finished]",
    ]);
  });

  it("shows the newest five of a longer level, and the next ones on each further press", () => {
    expect(drawn(list, { shown: { top: 5 } }).slice(4)).toEqual(["late6", "late5", "late4", "late3", "late2", "[show 3 more, hide finished]"]);
    expect(drawn(list, { shown: { top: 10 } }).slice(4)).toEqual(["late6", "late5", "late4", "late3", "late2", "late1", "old2", "old1", "[hide finished]"]);
    const long = [going("now"), ...many("past", 12)];
    expect(drawn(long, { shown: { top: 5 } }).at(-1)).toBe("[show 5 more, hide finished]");
    expect(drawn(long, { shown: { top: 10 } }).at(-1)).toBe("[show 2 more, hide finished]");
  });

  it("folds a branch by itself once nothing under it runs, unless the person opened it", () => {
    const ended = [done("research", [done("codex"), done("gemini")]), going("other")];
    expect(drawn(ended, { shown: { top: 5 } })).toEqual(["other", "research (2, folded)", "[hide finished]"]);
    expect(drawn(ended, { shown: { top: 5 }, branches: { research: true } })).toEqual(["other", "research (2, open)", "  gemini", "  codex", "[hide finished]"]);
  });

  it("keeps a running branch folded once the person folded it", () => {
    expect(drawn(list, { branches: { research: false } })).toEqual(["research (4, folded)", "[show 8 finished]"]);
  });

  it("shows a finished branch's rows at once when its arrow is pressed, with a button only for the ones past five", () => {
    const small = [going("now"), done("past", many("step", 3))];
    expect(drawn(small, { shown: { top: 5 }, branches: { past: true } })).toEqual(["now", "past (3, open)", "  step3", "  step2", "  step1", "[hide finished]"]);
    const large = [going("now"), done("past", many("step", 7))];
    expect(drawn(large, { shown: { top: 5 }, branches: { past: true } }).slice(2, -1)).toEqual(["  step7", "  step6", "  step5", "  step4", "  step3", "  [show 2 more]"]);
  });

  it("keeps a row that just ended where it was for as long as it is held, branch and all", () => {
    const after = [going("first"), done("research", [done("codex"), going("gemini")].map((node) => ({ ...node, runningInBranch: false }))), going("last")];
    expect(drawn(after, { held: ["research", "codex"] })).toEqual(["first", "research (2, open)", "  codex", "  [show 1 finished]", "last"]);
    expect(drawn(after)).toEqual(["first", "last", "[show 1 finished]"]);
  });

  it("says which lines pass a row and where a level's line ends, so the fold button stands clear of them", () => {
    const rows = foldRows([going("a", [going("a1", [going("a1x")]), going("a2"), done("a3")]), going("b")], "top", fold(), 1);
    expect(rows.map((row) => `${row.key} ${row.kind === "node" ? (row.lastOfLevel ? "ends" : "goes on") : "button"} [${row.continuingLevels.join(",")}]`)).toEqual([
      "a goes on []",
      "a1 goes on [1]",
      "a1x ends [1,2]",
      "a2 ends [1]",
      "fold:a button [1]",
      "b ends []",
    ]);
  });
});
