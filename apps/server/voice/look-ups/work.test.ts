import { describe, expect, it } from "vite-plus/test";

import { createTrackedTasks, setTrackedState } from "../../tracked-tasks.ts";
import { lookUpScene, MINUTE, NOW } from "./testing.ts";
import { lookAtWork } from "./work.ts";

type Scene = ReturnType<typeof lookUpScene>;

async function look(scene: Scene): Promise<string> {
  const answer = await lookAtWork.answer({}, scene.call, scene.readers);
  if ("refused" in answer) throw new Error(answer.refused);
  return answer.report;
}

describe("looking at where the work stands", () => {
  it("tells what this chat does now, with the last step, what still runs and the last result of the call", async () => {
    const scene = lookUpScene();
    const { bot, engine, setLive, step } = scene;
    step(bot.threadId, { name: "Bash", summary: "pnpm build", ok: true }, NOW - 2 * MINUTE);
    setLive(bot.threadId, { busy: true, activity: "working", turnStartedAt: NOW - 12 * MINUTE });
    engine.start({ threadId: bot.threadId, command: "pnpm dev", startedAt: NOW - 10 * MINUTE, stop: async () => true });
    await expect.poll(() => look(scene)).toContain("pnpm dev");
    expect(await look(scene)).toBe([
      "This chat: working for 12 minutes.",
      "  Last step, 2 minutes ago: ran pnpm build",
      "  Still running for 10 minutes: pnpm dev",
      "No result has come back on this call yet.",
    ].join("\n"));
  });

  it("lists the bot's open tasks first, then the ones done lately", async () => {
    const scene = lookUpScene();
    const made = createTrackedTasks({ botId: scene.bot.id, prefixFrom: "Pepper", editor: "tako", threadId: scene.bot.threadId, mayOwn: () => false }, [{ title: "Send the newsletter" }, { title: "Fix the login page" }]);
    if (!made.ok) throw new Error(made.errors.join());
    setTrackedState(scene.bot.id, made.tasks[0]!.key, "done", null);
    const lines = (await look(scene)).split("\n").filter((line) => line.startsWith("Task"));
    expect(lines).toEqual([expect.stringMatching(/^Task "Fix the login page": in progress, changed /), expect.stringMatching(/^Task "Send the newsletter": done, changed /)]);
  });

  it("lists open tasks with the state of their pull request, and says when that state cannot be reached", async () => {
    const scene = lookUpScene();
    createTrackedTasks({ botId: scene.bot.id, prefixFrom: "Pepper", editor: "tako", threadId: scene.bot.threadId, mayOwn: () => false }, [
      { title: "Fix the login page", links: [{ pr_url: "https://github.com/acme/shop/pull/12" }] },
      { title: "Write the notes", links: [{ pr_url: "https://github.com/acme/shop/pull/13" }] },
      { title: "Elsewhere", links: [{ pr_url: "https://git.example.com/acme/shop/pull/14" }] },
    ]);
    const pull = { state: "merged" as const, title: "", description: "", author: { login: "sam" }, head: "a", base: "b", additions: 1, deletions: 1 };
    scene.readers.pullRequest = ({ number }) => number === 13 ? new Promise(() => {}) : Promise.resolve({ pull });
    const report = await look(scene);
    expect(report).toMatch(/Task "Fix the login page": in progress, .*, pull request merged/);
    expect(report).toMatch(/Task "Write the notes": in progress, .*, pull request state not known/);
    expect(report).toMatch(/Task "Elsewhere": in progress, .*, pull request state not known/);
  });

  it("names the question the work waits on", async () => {
    const scene = lookUpScene();
    scene.store.appendMessage(scene.bot.threadId, { role: "bot", kind: "options", card: { title: "Which hotel?", subtitle: "Two are free", options: ["Harbour Inn", "Old Mill"], requestId: "ask-1" }, at: NOW });
    scene.setLive(scene.bot.threadId, { busy: true, activity: "waiting-on-you" });
    const report = await look(scene);
    expect(report).toContain("waiting for the user");
    expect(report).toContain("Which hotel?: Two are free");
  });

  it.each([["an argument it does not take", { bot: "Basil" }], ["text that is no JSON", "{"], ["a list", [1]]])("refuses %s in plain words", async (_name, args) => {
    const scene = lookUpScene();
    expect(await lookAtWork.answer(args, scene.call, scene.readers)).toEqual({ refused: expect.stringContaining("Nothing was looked up") });
  });
});
