import { describe, expect, it } from "vite-plus/test";

import { buildTurnDigest } from "../../digest.ts";
import { toolDetailPreview } from "../../tool-summary.ts";
import { lookAtEdits } from "./edits.ts";
import { lookUpScene, MINUTE, NOW } from "./testing.ts";

type Scene = ReturnType<typeof lookUpScene>;

async function look(scene: Scene, args: unknown = {}): Promise<string> {
  const answer = await lookAtEdits.answer(args, scene.call, scene.readers);
  if ("refused" in answer) throw new Error(answer.refused);
  return answer.report;
}

function shop() {
  const scene = lookUpScene();
  scene.setLive(scene.bot.threadId, { cwd: "/work/shop" });
  const edit = (name: string, input: unknown, minutesAgo: number, end: { ok?: boolean; output?: unknown } = { ok: true }) =>
    scene.step(scene.bot.threadId, { name, input: toolDetailPreview(input), ok: end.ok, output: toolDetailPreview(end.output) }, NOW - minutesAgo * MINUTE);
  return { ...scene, edit };
}

describe("looking at what changed", () => {
  it("counts the lines of each file and shows only the changed parts, newest first", async () => {
    const scene = shop();
    scene.edit("Edit", { file_path: "/work/shop/src/cart.ts", old_string: "const a = 1;\nreturn a;", new_string: "const a = 2;\nlog(a);\nreturn a;" }, 9);
    scene.edit("Write", { file_path: "/work/shop/notes.md", content: "secret plan\nsecond line\n" }, 5);
    scene.edit("Edit", { file_path: "/work/shop/new.ts", old_string: "", new_string: "the whole of it" }, 4);
    scene.edit("Edit", { file_path: "/work/shop/src/broken.ts", old_string: "a", new_string: "b" }, 2, { ok: false });
    expect(await look(scene)).toBe([
      "new.ts: written whole, lines added 1, removed 0, last 4 minutes ago",
      "notes.md: written whole, lines added 2, removed 0, last 5 minutes ago",
      "src/cart.ts: lines added 2, removed 1, last 9 minutes ago",
      "",
      "In src/cart.ts:", "- const a = 1;", "+ const a = 2;", "+ log(a);",
    ].join("\n"));
  });

  it("reads the other ways engines write a change down", async () => {
    const scene = shop();
    scene.edit("edit", [
      { path: "/work/shop/a.ts", kind: { type: "update" }, diff: "@@ -1,2 +1,2 @@\n same\n-old a\n+new a\n" },
      { path: "/work/shop/b.ts", kind: { type: "add" }, diff: "one\ntwo\n" },
      { path: "/work/shop/c.ts", kind: { type: "delete" }, diff: "one\n" },
    ], 4);
    scene.edit("apply_patch", { input: "*** Begin Patch\n*** Update File: d.ts\n@@\n-old d\n+new d\n*** End Patch" }, 3);
    scene.edit("edit", undefined, 2, { ok: true, output: [{ type: "diff", path: "/work/shop/e.ts", oldText: "old e", newText: "new e" }] });
    const report = await look(scene);
    expect(report).toContain("a.ts: lines added 1, removed 1");
    expect(report).toContain("b.ts: written whole, lines added 2, removed 0");
    expect(report).toContain("c.ts: deleted, lines added 0, removed 1");
    expect(report).toContain("In d.ts:\n- old d\n+ new d");
    expect(report).toContain("In e.ts:\n- old e\n+ new e");
  });

  it("goes on past output it cannot read, such as a bare Windows path", async () => {
    const scene = shop();
    scene.step(scene.bot.threadId, { name: "Edit", ok: true, output: 'saved "path": "C:\\Users\\sam" and more' }, NOW);
    scene.edit("Edit", { file_path: "/work/shop/a.ts", old_string: "a", new_string: "b" }, 1);
    scene.edit("write_to_file", { TargetFile: "C:\\work\\long.ts", CodeContent: "word ".repeat(3_000) }, 2);
    const report = await look(scene);
    expect(report).toContain("a.ts: lines added 1");
    expect(report).toContain("C:/work/long.ts: changed, how much is not recorded");
  });

  it("never reports an unchanged line of a very large replacement as changed", async () => {
    const lines = (count: number) => Array.from({ length: count }, (_, index) => `${index % 10}`);
    const scene = shop();
    const half = lines(210), same = lines(450);
    scene.edit("Edit", { file_path: "/work/shop/one-line.ts", old_string: [...half, "old", ...half].join("\n"), new_string: [...half, "new", ...half].join("\n") }, 1);
    expect(await look(scene)).toBe("one-line.ts: lines added 1, removed 1, last 1 minute ago\n\nIn one-line.ts:\n- old\n+ new");
    const other = shop();
    other.edit("Edit", { file_path: "/work/shop/moved.ts", old_string: ["a", ...same, "b"].join("\n"), new_string: ["c", ...same, "d"].join("\n") }, 1);
    expect(await look(other)).toBe("moved.ts: changed, too large to compare, last 1 minute ago");
  });

  it("keeps files with the same name in two projects apart", async () => {
    const scene = shop();
    const second = scene.openChat("Second shop");
    scene.setLive(second, { cwd: "/work/outlet" });
    scene.edit("Edit", { file_path: "/work/shop/src/cart.ts", old_string: "a", new_string: "b" }, 2);
    scene.step(second, { name: "Edit", input: toolDetailPreview({ file_path: "/work/outlet/src/cart.ts", old_string: "c", new_string: "d\ne" }), ok: true }, NOW - MINUTE);
    expect(await look(scene)).toBe([
      "src/cart.ts in outlet: lines added 2, removed 1, last 1 minute ago",
      "src/cart.ts in shop: lines added 1, removed 1, last 2 minutes ago",
      "",
      "In src/cart.ts in outlet:", "- c", "+ d", "+ e",
      "In src/cart.ts in shop:", "- a", "+ b",
    ].join("\n"));
    for (const file of ["/work/shop/src/cart.ts", "src/cart.ts in shop", "./shop/src/cart.ts"]) {
      const report = await look(scene, { file });
      expect(report).toContain("+ b");
      expect(report).not.toContain("+ d");
    }
  });

  it("tells two projects apart whose folders end alike", async () => {
    const scene = lookUpScene();
    for (const owner of ["ada", "sam"]) {
      const chat = scene.openChat(owner);
      scene.setLive(chat, { cwd: `/work/${owner}/code/apps/shop` });
      scene.step(chat, { name: "Edit", input: toolDetailPreview({ file_path: `/work/${owner}/code/apps/shop/src/cart.ts`, old_string: "a", new_string: "b" }), ok: true }, NOW);
    }
    const report = await look(scene);
    expect(report).toContain("src/cart.ts in ada/code/apps/shop: ");
    expect(report).toContain("src/cart.ts in sam/code/apps/shop: ");
  });

  it("counts only removed lines when text is deleted, and only added ones when it is put in", async () => {
    const scene = shop();
    scene.edit("Edit", { file_path: "/work/shop/less.ts", old_string: "a\nb", new_string: "" }, 2);
    scene.edit("Edit", { path: "/work/shop/more.ts", edits: [{ oldText: "", newText: "x" }] }, 1);
    const report = await look(scene);
    expect(report).toContain("less.ts: lines added 0, removed 2");
    expect(report).toContain("more.ts: lines added 1, removed 0");
  });

  it("names a file once when the chat's folder and the edit spell its place differently", async () => {
    const scene = shop();
    scene.edit("Edit", { file_path: "/real/shop/src/a.ts", old_string: "a", new_string: "b" }, 2);
    const digest = buildTurnDigest({ turnId: "t", botId: scene.bot.id, threadId: scene.bot.threadId, at: NOW, durationMs: 1, activities: [], memory: [], files: { changed: ["src/a.ts"], added: [], deleted: [] }, reply: "", hookCoverage: "none" });
    scene.store.appendMessage(scene.bot.threadId, { role: "bot", kind: "digest", digest, at: NOW - MINUTE });
    expect(await look(scene)).not.toContain("not recorded");
  });

  it("finds a file by its full path in a chat with no folder of its own", async () => {
    const scene = lookUpScene();
    scene.step(scene.bot.threadId, { name: "apply_patch", input: "*** Begin Patch\n*** Update File: src/cart.ts\n@@\n-a\n+b\n*** End Patch", ok: true }, NOW);
    expect(await look(scene, { file: "/work/shop/src/cart.ts" })).toContain("+ b");
  });

  it("names a file a command changed, whose parts are not recorded", async () => {
    const scene = shop();
    const digest = buildTurnDigest({ turnId: "t", botId: scene.bot.id, threadId: scene.bot.threadId, at: NOW, durationMs: 1, activities: [], memory: [], files: { changed: ["package.json"], added: [], deleted: ["old.txt"] }, reply: "", hookCoverage: "none" });
    scene.store.appendMessage(scene.bot.threadId, { role: "bot", kind: "digest", digest, at: NOW - MINUTE });
    const report = await look(scene);
    expect(report).toContain("package.json: changed, how much is not recorded");
    expect(report).toContain("old.txt: deleted");
  });

  it("keeps to the file asked for", async () => {
    const scene = shop();
    scene.edit("Edit", { file_path: "/work/shop/src/cart.ts", old_string: "a", new_string: "b" }, 2);
    scene.edit("Edit", { file_path: "/work/shop/src/menu.ts", old_string: "c", new_string: "d" }, 1);
    for (const file of ["Cart.ts", "/work/shop/src/cart.ts"]) {
      const report = await look(scene, { file });
      expect(report).toContain("src/cart.ts");
      expect(report).not.toContain("menu.ts");
    }
    expect(await look(scene, { file: "submarine.ts" })).toBe("No recent change to a file with that name is recorded.");
  });

  it("stays within 2000 characters for a great many and very large changes", async () => {
    const scene = shop();
    for (let index = 0; index < 40; index += 1) scene.edit("Edit", { file_path: `/work/shop/${"deep/".repeat(30)}file-${index}.ts`, old_string: "x".repeat(900), new_string: "line\n".repeat(200) }, index);
    scene.edit("Write", { file_path: "/work/shop/huge.ts", content: "word ".repeat(9_000) }, 0);
    const report = await look(scene);
    expect(report.length).toBeLessThanOrEqual(2_000);
    expect(report).toContain("huge.ts: changed, how much is not recorded");
    expect(report).toContain("more not listed");
  });

  it.each([["a file of the wrong kind", { file: ["a"] }], ["an unknown argument", { path: "a" }]])("refuses %s in plain words", async (_name, args) => {
    const scene = shop();
    expect(await lookAtEdits.answer(args, scene.call, scene.readers)).toEqual({ refused: expect.stringContaining("Nothing was looked up") });
  });
});
