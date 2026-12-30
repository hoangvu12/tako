import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { withLimitFixture, messagesOf, recoveryLines, noticeLines } from "./testing/limit-reset-fixture.ts";

const RESETS_AFTER_S = 60, CARRIES_ON_AFTER_RESET_MS = 1_000, ANSWERS_LATE_AT_MOST_MS = 20_000, ASKED_LATE_AT_MOST_MS = 30_000;

it.each([
  ["as its turns end", false],
  ["as Automatic recovery stops its turns before they start, with no other AI to take them", true],
])("a signed-out Claude with nothing to carry on: every refused turn fails, but the way to sign in is said once (%s)", async (_how, recovering) => {

  await withLimitFixture({ signedOut: true, codex: false }, async ({ api, control, claudePrompts, evidence }) => {
    const { bot } = await control("new-bot", "--name", "Kai");
    const threadId = bot.activeTaskId;
    if (recovering) await api("PUT", "/api/config", { automaticRecovery: { enabled: true, backup: bot.modelSelection } });
    const told = "Verification fixture is signed out on this computer. Sign in again in Settings → Models to keep using it.";
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Draft the launch plan");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Are you there?");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    const { task: other } = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Another thing" });
    await control("send", "--bot", bot.id, "--task", other.threadId, "--text", "And the budget");
    expect((await control("wait", "--bot", bot.id, "--task", other.threadId, "--timeout", "30")).status).toBe("failed");
    expect(claudePrompts()).toHaveLength(3);
    const messages = [...await messagesOf(api, threadId), ...await messagesOf(api, other.threadId)];
    const refused = { name: "error: Not logged in · Please run /login", ok: false, setup: true };
    expect(messages.filter((message) => message.tool?.ok === false), "each refused turn shows it failed, with the sign-in that fixes it")
      .toEqual(Array(3).fill(expect.objectContaining({ tool: { ...refused, reason: "signed_out", errorRef: expect.stringMatching(/^D-/) } })));
    expect(messages.filter((message) => message.tool?.name?.startsWith("notice:")).map((message) => message.tool))
      .toEqual([{ name: `notice: ${told}`, ok: true, setup: true }]);
    const notified = (await api("GET", "/api/notifications")).notifications as any[];
    expect(notified.filter((entry) => entry.kind === "notice").map((entry) => entry.body)).toEqual([told]);
    expect(notified.filter((entry) => entry.kind !== "notice"), "no notice a turn").toEqual([]);
    evidence.push({ messages, notified });
  });
}, 180_000);

it("with no other AI and the default wait, holds the turn with one calm line, keeps it across a restart and carries on after the reset", async () => {
  await withLimitFixture({ codex: false, isClockMoved: true }, async ({ api, control, limit, lift, claudePrompts, restart, evidence, dataDir, clock }) => {
    const resetsAt = Math.floor(clock.now() / 1000) + RESETS_AFTER_S, carriesOnAt = resetsAt * 1000 + CARRIES_ON_AFTER_RESET_MS;
    limit(resetsAt);
    const { bot } = await control("new-bot", "--name", "Scout");
    const threadId = bot.activeTaskId;
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Write the quarterly report");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    const held = await messagesOf(api, threadId);

    expect(noticeLines(held)).toEqual([]);
    expect(recoveryLines(held)).toEqual([]);
    expect(held.find((message) => message.tool?.name?.startsWith("error:")).tool.limitHold).toEqual({ resetsAt: resetsAt * 1000 });
    const heldTurns = () => JSON.parse(readFileSync(join(dataDir, "limit-held-turns.json"), "utf8"));
    const saved = heldTurns();
    expect(saved).toEqual([expect.objectContaining({ botId: bot.id, threadId, engine: "claude", engineName: "Claude", resetsAt: resetsAt * 1000, resumes: 0, request: "Write the quarterly report" })]);

    await restart();
    expect((await api("GET", "/api/instances")).instances, "the app takes held turns up again once its AI programs have answered").not.toEqual([]);
    lift();
    await clock.moveTo(carriesOnAt - 1_000);
    expect(heldTurns(), "a second before it carries on, the turn is still held").toEqual(saved);
    await clock.happensBy(carriesOnAt, ASKED_LATE_AT_MOST_MS, () => expect(claudePrompts()).toHaveLength(2));
    const resumedPrompt = JSON.stringify(claudePrompts()[1]);
    expect(resumedPrompt).toContain("cut off because Claude's usage limit was reached");
    expect(resumedPrompt).toContain("Write the quarterly report");
    await expect.poll(async () => (await messagesOf(api, threadId)).findLast((message) => message.role === "bot" && message.kind === "text")?.text, { timeout: 30_000 })
      .toBe("hello from fake claude");
    const after = await messagesOf(api, threadId);
    const answeredAt = after.findLast((message) => message.role === "bot" && message.kind === "text").at;
    expect(answeredAt).toBeGreaterThanOrEqual(carriesOnAt);
    expect(answeredAt).toBeLessThanOrEqual(carriesOnAt + ANSWERS_LATE_AT_MOST_MS);
    expect(recoveryLines(after)).toEqual([]);
    expect(noticeLines(after)).toEqual([]);
    expect(after.find((message) => message.tool?.name?.startsWith("error:")).tool.limitHold).toBeUndefined();
    await expect.poll(heldTurns, { timeout: 10_000 }).toEqual([]);
    evidence.push({ held, after });
  });
}, 180_000);

it("Stop ends a held turn: nothing runs after the reset", async () => {
  await withLimitFixture({ codex: false, isClockMoved: true }, async ({ api, control, limit, lift, claudePrompts, clock }) => {
    const resetsAt = Math.floor(clock.now() / 1000) + RESETS_AFTER_S;
    limit(resetsAt);
    const { bot } = await control("new-bot", "--name", "Scout");
    const threadId = bot.activeTaskId;
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Write the quarterly report");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    expect((await messagesOf(api, threadId)).find((message) => message.tool?.name?.startsWith("error:")).tool.limitHold).toBeDefined();
    await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId });
    const stopped = await messagesOf(api, threadId);
    expect(stopped.find((message) => message.tool?.name?.startsWith("error:")).tool.limitHold).toBeUndefined();
    expect(noticeLines(stopped)).toEqual([]);
    lift();
    await clock.moveTo(resetsAt * 1000 + 4_000);
    await expect.poll(async () => (await api("GET", "/api/bots")).bots.some((entry: any) => entry.busy), { timeout: 30_000 }).toBe(false);
    expect(claudePrompts()).toHaveLength(1);
  });
}, 120_000);
