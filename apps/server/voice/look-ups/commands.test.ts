import { describe, expect, it } from "vite-plus/test";

import { toolDetailPreview } from "../../tool-summary.ts";
import { lookAtCommands } from "./commands.ts";
import { DAY, lookUpScene, MINUTE, NOW } from "./testing.ts";

type Scene = ReturnType<typeof lookUpScene>;

async function look(scene: Scene, args: unknown = {}): Promise<string> {
  const answer = await lookAtCommands.answer(args, scene.call, scene.readers);
  if ("refused" in answer) throw new Error(answer.refused);
  return answer.report;
}

const input = (command: string) => toolDetailPreview({ command });

describe("looking at the commands that ran", () => {
  it("tells how each run ended, whichever way its engine writes that down, newest first", async () => {
    const scene = lookUpScene();
    const { bot, step } = scene;
    step(bot.threadId, { name: "Bash", input: input("pnpm lint"), summary: "pnpm lint", ok: true, output: "No problems found" }, NOW - 9 * MINUTE);
    step(bot.threadId, { name: "Bash", input: input("pnpm test"), summary: "pnpm test", ok: false, output: "Exit code 1\n3 passed\n1 failed: cart total" }, NOW - 6 * MINUTE);
    step(bot.threadId, { name: "cargo test --all", input: input("cargo test --all"), summary: "cargo test --all", ok: true, output: toolDetailPreview({ output: "test result: ok. 12 passed", exitCode: 0 }) }, NOW - 3 * MINUTE);
    step(bot.threadId, { name: "Read", input: toolDetailPreview({ file_path: "/work/a.ts" }), ok: true, output: "text of a file" }, NOW - MINUTE);
    expect(await look(scene)).toBe([
      "cargo test --all", "  started 3 minutes ago, ended well, exit code 0. It printed last:", "test result: ok. 12 passed",
      "pnpm test", "  started 6 minutes ago, failed, exit code 1. It printed last:", "3 passed", "1 failed: cart total",
      "pnpm lint", "  started 9 minutes ago, ended well. It printed last:", "No problems found",
    ].join("\n"));
  });

  it.each([
    ["a list", "[1,2]", /1,?\s*2/],
    ["an object", '{"passed":12}', /"passed": ?12/],
    ["an object with fields like an engine's", '{"output":"dist","files":3}', /"files": ?3/],
  ])("shows %s a command printed as JSON, however its engine wraps it", async (_name, printed, shown) => {
    for (const output of [printed, { output: printed, exitCode: 0 }, [{ type: "text", text: printed }], { content: [{ type: "text", text: printed }] }]) {
      const scene = lookUpScene();
      scene.step(scene.bot.threadId, { name: "Bash", input: input("report --json"), ok: true, output: toolDetailPreview(output) }, NOW - MINUTE);
      expect(await look(scene)).toMatch(shown);
    }
    const scene = lookUpScene();
    scene.step(scene.bot.threadId, { name: "Bash", input: input("report --json"), ok: true, output: toolDetailPreview(printed), savedOutput: scene.saveOutput(scene.bot.threadId, JSON.stringify({ stdout: printed, stderr: "" })) }, NOW - MINUTE);
    expect(await look(scene)).toMatch(shown);
  });

  it.each([
    ["an output alone", { output: "12 passed" }, "ended well"],
    ["an output with its exit code", { output: "12 passed", exit_code: 1 }, "failed, exit code 1"],
    ["nested content", [{ type: "content", content: { type: "text", text: "12 passed" } }], "ended well"],
  ])("shows the words themselves when an engine sends %s", async (_name, output, ending) => {
    const scene = lookUpScene();
    scene.step(scene.bot.threadId, { name: "Bash", input: input("pnpm test"), ok: true, output: toolDetailPreview(output) }, NOW - MINUTE);
    expect(await look(scene)).toBe(`pnpm test\n  started 1 minute ago, ${ending}. It printed last:\n12 passed`);
  });

  it.each([
    ["a failed run that printed a good ending", false, "Exit code 0 from dependent task\n1 failed", "failed. It printed last:\nExit code 0 from dependent task\n1 failed"],
    ["a failed run that reports a good code", false, toolDetailPreview({ output: "1 failed", exitCode: 0 }), "failed. It printed last:\n1 failed"],
    ["a good run that printed a bad ending", true, "Exit code 3\nis what the script expects", "ended well. It printed last:\nExit code 3\nis what the script expects"],
  ])("goes by how %s really ended", async (_name, ok, output, ending) => {
    const scene = lookUpScene();
    scene.step(scene.bot.threadId, { name: "Bash", input: input("pnpm test"), ok, output }, NOW - MINUTE);
    expect(await look(scene)).toBe(`pnpm test\n  started 1 minute ago, ${ending}`);
  });

  it("leaves out a run from over a week ago, also in a chat that is used today", async () => {
    const scene = lookUpScene();
    scene.step(scene.bot.threadId, { name: "Bash", input: input("pnpm old"), ok: true, output: "done" }, NOW - 8 * DAY);
    scene.step(scene.bot.threadId, { name: "Bash", input: input("pnpm new"), ok: true, output: "done" }, NOW - MINUTE);
    expect(await look(scene)).toBe("pnpm new\n  started 1 minute ago, ended well. It printed last:\ndone");
  });

  it("finds a run by words in its command or in what it printed, and says when none has them", async () => {
    const scene = lookUpScene();
    scene.step(scene.bot.threadId, { name: "Bash", input: input("pnpm test"), ok: false, output: "Exit code 1\n1 failed: cart total" }, NOW - 6 * MINUTE);
    scene.step(scene.bot.threadId, { name: "Bash", input: input("git status"), ok: true, output: "clean" }, NOW - MINUTE);
    expect(await look(scene, { words: "tests" })).not.toContain("git status");
    expect(await look(scene, { words: "cart" })).toContain("pnpm test");
    expect(await look(scene, { words: "submarine" })).toBe("No recent command or test run has those words.");
  });

  it("reads the end of a long output from the saved whole, and does not pass a cut preview off as the end", async () => {
    const scene = lookUpScene();
    const long = `${"compiling a module\n".repeat(900)}Tests: 210 passed`;
    scene.step(scene.bot.threadId, { name: "Bash", input: input("make all"), ok: true, output: toolDetailPreview(long), savedOutput: scene.saveOutput(scene.bot.threadId, JSON.stringify({ stdout: long, stderr: "" })) }, NOW - MINUTE);
    expect(await look(scene)).toContain("Tests: 210 passed");
    const other = lookUpScene();
    other.step(other.bot.threadId, { name: "Bash", input: input("make all"), ok: true, output: toolDetailPreview(long) }, NOW - MINUTE);
    const report = await look(other);
    expect(report).toContain("its end was not kept");
    expect(report).not.toContain("compiling");
  });

  it("shows a command that still runs with what it printed so far, once", async () => {
    const scene = lookUpScene();
    scene.step(scene.bot.threadId, { name: "Bash", input: input("pnpm dev"), ok: true, output: "Command is running in the background" }, NOW - 4 * MINUTE);
    const run = scene.engine.start({ threadId: scene.bot.threadId, command: "pnpm dev", startedAt: NOW - 4 * MINUTE, stop: async () => true });
    run.print("listening on 5199\n");
    await expect.poll(() => look(scene)).toBe("pnpm dev\n  started 4 minutes ago, still running. It printed last:\nlistening on 5199");
    run.end("failed");
    expect(await look(scene)).toContain("failed");
  });

  it("matches each running command to its own step, also behind a shell call or after a long wait for a yes", async () => {
    const scene = lookUpScene();
    const { bot, engine, step } = scene;
    const start = (command: string, startedAt: number) => engine.start({ threadId: bot.threadId, command, startedAt, stop: async () => true });
    step(bot.threadId, { name: "/bin/zsh -lc 'pnpm dev'", input: input("/bin/zsh -lc 'pnpm dev'") }, NOW - 9 * MINUTE);
    step(bot.threadId, { name: "Bash", input: input("pnpm test"), ok: false, output: "Exit code 1\nfirst try" }, NOW - 6 * MINUTE);
    step(bot.threadId, { name: "Bash", input: input("pnpm test"), ok: true, output: "waiting" }, NOW - 5 * MINUTE);
    start("pnpm dev", NOW - 9 * MINUTE).print("dev server\n");
    start("pnpm test", NOW - 3 * MINUTE).print("second try\n");
    await expect.poll(() => look(scene)).toBe([
      "pnpm test", "  started 5 minutes ago, still running. It printed last:", "second try",
      "pnpm test", "  started 6 minutes ago, failed, exit code 1. It printed last:", "first try",
      "pnpm dev", "  started 9 minutes ago, still running. It printed last:", "dev server",
    ].join("\n"));
  });

  it("stays within 2000 characters and masks a key that was printed", async () => {
    const scene = lookUpScene();
    const key = `sk-ant-api03-${"a1B2c3D4".repeat(10)}`;
    for (let index = 0; index < 30; index += 1) scene.step(scene.bot.threadId, { name: "Bash", input: input(`echo ${"long ".repeat(200)}`), ok: true, output: `${"word ".repeat(1_000)}\n${key}` }, NOW - index * MINUTE);
    const report = await look(scene);
    expect(report.length).toBeLessThanOrEqual(2_000);
    expect(report).toMatch(/\(\d+ more not listed\)$/);
    expect(report).not.toContain(key);
  });

  it("says so when nothing ran", async () => {
    expect(await look(lookUpScene())).toBe("No command or test ran in the last seven days.");
  });

  it.each([["words of the wrong kind", { words: 4 }], ["words without end", { words: "a".repeat(5_000) }], ["an unknown argument", { cwd: "/" }]])("refuses %s in plain words", async (_name, args) => {
    const scene = lookUpScene();
    expect(await lookAtCommands.answer(args, scene.call, scene.readers)).toEqual({ refused: expect.stringContaining("Nothing was looked up") });
  });
});
