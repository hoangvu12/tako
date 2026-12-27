import { describe, expect, it } from "vite-plus/test";

import { createTrackedTasks } from "../../tracked-tasks.ts";
import { lookUpScene, MINUTE, NOW } from "./testing.ts";
import { lookAtWork } from "./work.ts";

type Scene = ReturnType<typeof lookUpScene>;

async function look(scene: Scene): Promise<string> {
  const answer = await lookAtWork.answer({}, scene.call, scene.readers);
  if ("refused" in answer) throw new Error(answer.refused);
  return answer.report;
}

const track = (scene: Scene, tasks: unknown[]) =>
  createTrackedTasks({ botId: scene.bot.id, prefixFrom: "Pepper", editor: "tako", threadId: scene.bot.threadId, mayOwn: () => false }, tasks);

describe("looking at where the work stands", () => {
  it("tells what this chat and its helpers do now, with the last step and what still runs", async () => {
    const scene = lookUpScene();
    const { bot, engine, openChat, say, setLive, step } = scene;
    step(bot.threadId, { name: "Bash", summary: "pnpm build", ok: true }, NOW - 2 * MINUTE);
    setLive(bot.threadId, { busy: true, activity: "working", turnStartedAt: NOW - 12 * MINUTE });
    const helper = openChat("Compare hotels");
    step(helper, { name: "WebSearch", step: { activity: "web", target: "hotels in Lisbon" }, ok: true }, NOW - MINUTE);
    setLive(helper, { background: true, busy: true, activity: "working", turnStartedAt: NOW - 5 * MINUTE });
    const done = openChat("Sort receipts");
    say(done, "bot", "All **42** receipts are sorted.", NOW - 30 * MINUTE);
    setLive(done, { background: true });
    engine.start({ threadId: bot.threadId, command: "pnpm dev", startedAt: NOW - 10 * MINUTE, stop: async () => true });
    await expect.poll(() => look(scene)).toContain("pnpm dev");
    expect(await look(scene)).toBe([
      "This chat: working for 12 minutes.",
      "  Last step, 2 minutes ago: ran pnpm build",
      "  Still running for 10 minutes: pnpm dev",
      "No result has come back on this call yet.",
      'Helper "Compare hotels": working for 5 minutes.',
      "  Last step, 1 minute ago: Searched the web hotels in Lisbon",
      'Helper "Sort receipts": not working right now.',
      "  Last answer, 30 minutes ago: All 42 receipts are sorted.",
    ].join("\n"));
  });

  it("names the question the work waits on", async () => {
    const scene = lookUpScene();
    scene.store.appendMessage(scene.bot.threadId, { role: "bot", kind: "options", card: { title: "Which hotel?", subtitle: "Two are free", options: ["Harbour Inn", "Old Mill"], requestId: "ask-1" }, at: NOW });
    scene.setLive(scene.bot.threadId, { busy: true, activity: "waiting-on-you" });
    const report = await look(scene);
    expect(report).toContain("waiting for the user");
    expect(report).toContain("Which hotel?: Two are free");
  });

  it("lists open tasks with the state of their pull request, and says when that state cannot be reached", async () => {
    const scene = lookUpScene();
    track(scene, [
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

  it("stays within 2000 characters with many busy helpers and says how many are left out", async () => {
    const scene = lookUpScene();
    for (let index = 0; index < 15; index += 1) {
      const helper = scene.openChat(`Helper ${index} ${"long title ".repeat(30)}`);
      scene.step(helper, { name: "Bash", summary: "x".repeat(200), ok: true }, NOW);
      scene.setLive(helper, { background: true, busy: true });
    }
    const report = await look(scene);
    expect(report.length).toBeLessThanOrEqual(2_000);
    expect(report).toMatch(/\(\d+ more not listed\)$/);
  });

  it.each([["an argument it does not take", { bot: "Basil" }], ["text that is no JSON", "{"], ["a list", [1]]])("refuses %s in plain words", async (_name, args) => {
    const scene = lookUpScene();
    expect(await lookAtWork.answer(args, scene.call, scene.readers)).toEqual({ refused: expect.stringContaining("Nothing was looked up") });
  });
});
