import { expect, it } from "vite-plus/test";
import { codex, withLimitFixture, messagesOf, recoveryLines } from "./testing/limit-reset-fixture.ts";
import type { MovedClock } from "./testing/moved-clock.ts";

const RESETS_AFTER_S = 30, STARTS_LATE_AT_MOST_MS = 11_000, ENDS_LATE_AT_MOST_MS = 30_000;

async function continuesOnTime(clock: MovedClock, api: (method: string, path: string) => Promise<any>, routineId: string, dueAt: number): Promise<any> {
  const run = async () => (await api("GET", "/api/routines")).runs.find((candidate: any) => candidate.routineId === routineId);
  await clock.happensBy(dueAt, ENDS_LATE_AT_MOST_MS, async () => expect((await run())?.status).toBe("completed"));
  const done = await run();
  expect(done.startedAt).toBeGreaterThanOrEqual(dueAt);
  expect(done.startedAt).toBeLessThanOrEqual(dueAt + STARTS_LATE_AT_MOST_MS);
  return done;
}

it("with no other AI to carry on, the stopped turn's Continue sets up a run that continues the conversation once the limit resets", async () => {
  await withLimitFixture({ codex: false, isClockMoved: true }, async ({ api, control, limit, lift, claudePrompts, evidence, clock }) => {
    const resetsAt = Math.floor(clock.now() / 1000) + RESETS_AFTER_S;
    limit(resetsAt);
    const { bot } = await control("new-bot", "--name", "Scout");
    const threadId = bot.activeTaskId;
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Write the quarterly report");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    const stopped = await messagesOf(api, threadId);
    const failure = stopped.find((message) => message.tool?.name?.startsWith("error:"));
    expect(failure.tool).toMatchObject({ ok: false, limitResetsAt: resetsAt * 1000 });
    expect(recoveryLines(stopped)).toEqual([]);
    expect((await api("GET", "/api/limit-resets")).engines).toContainEqual(expect.objectContaining({ engine: "claude", blocked: true, resetsAt: resetsAt * 1000 }));

    const { routine } = await api("POST", "/api/limit-resets/continue", { botId: bot.id, threadId }, 201);
    expect(routine).toMatchObject({ sourceThreadId: threadId, enabled: true, nextRunAt: resetsAt * 1000 + 1_000, schedule: { type: "limit_reset", engine: "claude", repeat: "once" } });
    expect(routine.prompt).toContain("cut off because Verification fixture's usage limit was reached");
    const card = (await messagesOf(api, threadId)).find((message) => message.card?.routineRequest?.resultId === routine.id);
    expect(card.card).toMatchObject({ autoApplied: true, answered: "allow" });
    expect(claudePrompts()).toHaveLength(1);

    lift();
    const run = await continuesOnTime(clock, api, routine.id, resetsAt * 1000 + 1_000);
    const { routines } = await api("GET", "/api/routines");
    expect(run.threadId).toBe(threadId);
    expect(routines.find((candidate: any) => candidate.id === routine.id)).toMatchObject({ enabled: false, nextRunAt: null });
    const prompts = claudePrompts();
    expect(prompts).toHaveLength(2);
    expect(JSON.stringify(prompts[1])).toContain("Your previous turn here was cut off because Verification fixture's usage limit was reached");
    const after = await messagesOf(api, threadId);
    expect(after.findLast((message) => message.role === "bot" && message.kind === "text")).toMatchObject({ text: "hello from fake claude" });
    evidence.push({ stopped, routine, run, after });
  });
}, 120_000);

it("continues the conversation Continue was pressed in, also when the person has started a new one since", async () => {
  await withLimitFixture({ codex: false, isClockMoved: true }, async ({ api, control, limit, lift, clock }) => {
    const resetsAt = Math.floor(clock.now() / 1000) + RESETS_AFTER_S;
    limit(resetsAt);
    const { bot } = await control("new-bot", "--name", "Scout");
    const threadId = bot.activeTaskId;
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Write the quarterly report");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    const { routine } = await api("POST", "/api/limit-resets/continue", { botId: bot.id, threadId }, 201);
    await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Something else meanwhile" });
    lift();
    expect((await continuesOnTime(clock, api, routine.id, resetsAt * 1000 + 1_000)).threadId).toBe(threadId);
    expect((await messagesOf(api, threadId)).findLast((message) => message.role === "bot" && message.kind === "text")).toMatchObject({ text: "hello from fake claude" });
  });
}, 120_000);

it("continues on the backup engine with one line, and goes back to its own engine after the reset", async () => {
  await withLimitFixture({ recovery: { enabled: true, backup: codex }, isClockMoved: true }, async ({ api, control, limit, lift, claudePrompts, evidence, clock }) => {
    const resetsAt = Math.floor(clock.now() / 1000) + RESETS_AFTER_S;
    limit(resetsAt);
    const { bot } = await control("new-bot", "--name", "Planner");
    const threadId = bot.activeTaskId;
    const claudeModel = (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id).modelSelection;
    expect(claudeModel.instanceId).toBe("claude");
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Draft the launch plan");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    const first = await messagesOf(api, threadId);
    expect(recoveryLines(first)).toEqual([expect.stringMatching(/^recovery: Verification fixture hit its limit until .+, Codex is answering\.$/)]);
    expect(first.some((message) => message.tool?.ok === false)).toBe(false);
    expect(first.findLast((message) => message.role === "bot" && message.kind === "text")).toMatchObject({ text: "done from fake codex", turnSucceeded: true });
    const task = async (id: string) => (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id).tasks.find((entry: any) => entry.threadId === id);
    expect((await task(threadId)).modelSelection).toEqual(codex);
    expect((await task(threadId)).backup, "the app shows the backup answering and when it goes back").toEqual({ from: claudeModel, until: resetsAt * 1000 });
    expect(claudePrompts()).toHaveLength(1);

    const { task: other } = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Another thing" });
    await control("send", "--bot", bot.id, "--task", other.threadId, "--text", "And the budget");
    expect((await control("wait", "--bot", bot.id, "--task", other.threadId, "--timeout", "30")).status).toBe("settled");
    expect(recoveryLines(await messagesOf(api, other.threadId))).toHaveLength(1);
    expect(claudePrompts()).toHaveLength(1);

    lift();
    await clock.moveTo(resetsAt * 1000 + 500);
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Now polish it");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    const back = await messagesOf(api, threadId);
    expect(recoveryLines(back)).toEqual([
      expect.stringMatching(/, Codex is answering\.$/),
      "recovery: Verification fixture's limit has reset, so this conversation is back on Verification fixture.",
    ]);
    expect((await task(threadId)).modelSelection).toEqual(claudeModel);
    expect((await task(threadId)).backup).toBeUndefined();
    expect(claudePrompts()).toHaveLength(2);
    expect(JSON.stringify(claudePrompts()[1])).toContain("Now polish it");
    expect(back.findLast((message) => message.role === "bot" && message.kind === "text")).toMatchObject({ text: "hello from fake claude" });
    evidence.push({ first, back });
  });
}, 150_000);

it("never moves to another sign-in of the same engine; the stopped turn offers Continue instead", async () => {
  await withLimitFixture({ recovery: { enabled: true, backup: { instanceId: "claudeWork", model: "claude-sonnet-5" } }, secondClaude: true, codex: false },
    async ({ api, control, limit, claudePrompts }) => {
      const resetsAt = Math.floor(Date.now() / 1000) + 600;
      limit(resetsAt);
      const { bot } = await control("new-bot", "--name", "One account");
      const threadId = bot.activeTaskId;
      await control("send", "--bot", bot.id, "--task", threadId, "--text", "Summarize the inbox");
      expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("failed");
      const messages = await messagesOf(api, threadId);
      expect(recoveryLines(messages)).toEqual([]);
      expect(messages.find((message) => message.tool?.name?.startsWith("error:")).tool).toMatchObject({ ok: false, limitResetsAt: resetsAt * 1000 });
      expect(claudePrompts()).toHaveLength(1);
      expect((await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id).tasks.find((entry: any) => entry.threadId === threadId).modelSelection?.instanceId ?? "claude").toBe("claude");
    });
}, 120_000);

it("a model out of extra-usage credits moves its turns to the backup for a while, but never holds the engine's other models", async () => {
  await withLimitFixture({ recovery: { enabled: true, backup: codex } }, async ({ api, control, refuse, lift, claudePrompts, evidence }) => {
    const resetsAt = Math.floor(Date.now() / 1000) + 11 * 86_400;
    refuse({ status: "rejected", resetsAt, overageDisabledReason: "out_of_credits", isUsingOverage: false, errorCode: "credits_required" });
    const { bot } = await control("new-bot", "--name", "Hazel");
    const threadId = bot.activeTaskId;
    const answerIn = async (id: string) => (await messagesOf(api, id)).findLast((message) => message.role === "bot" && message.kind === "text");
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Remind me to commit");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    expect(await answerIn(threadId)).toMatchObject({ text: "done from fake codex" });
    expect(recoveryLines(await messagesOf(api, threadId)), "models by their names in the picker, the AI that answers last").toEqual([
      expect.stringMatching(/^recovery: Claude Opus [\d.]+ hit its limit, Claude Sonnet [\d.]+ is answering\.$/),
      expect.stringMatching(/^recovery: Claude Sonnet [\d.]+ hit its limit, Codex is answering\.$/),
    ]);
    expect(claudePrompts(), "the refused Opus, then the refused Sonnet that stands in for it").toHaveLength(2);
    expect((await api("GET", "/api/limit-resets")).engines).not.toContainEqual(expect.objectContaining({ engine: "claude", blocked: true }));

    lift();

    const { task: same } = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Another thing" });
    await control("send", "--bot", bot.id, "--task", same.threadId, "--text", "And check today's commits");
    expect((await control("wait", "--bot", bot.id, "--task", same.threadId, "--timeout", "30")).status).toBe("settled");
    expect(await answerIn(same.threadId)).toMatchObject({ text: "done from fake codex" });
    expect(claudePrompts(), "neither refused model is asked again").toHaveLength(2);

    const { instances } = await api("GET", "/api/instances") as { instances: any[] };
    const model = instances.find((instance) => instance.instanceId === "claude").models.options.map((option: any) => option.id).find((id: string) => id !== bot.modelSelection.model);
    const { task: other } = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "One more" });
    await api("PATCH", `/api/bots/${bot.id}/tasks/${other.threadId}`, { modelSelection: { instanceId: "claude", model } });
    await control("send", "--bot", bot.id, "--task", other.threadId, "--text", "And list today's commits");
    expect((await control("wait", "--bot", bot.id, "--task", other.threadId, "--timeout", "30")).status).toBe("settled");
    expect(claudePrompts()).toHaveLength(3);
    const reply = await answerIn(other.threadId);
    expect(reply).toMatchObject({ text: "hello from fake claude" });
    evidence.push({ reply, model });
  });
}, 120_000);

it.each(["first", "last"])("a bot with two backups of its own answers on the one that can take over, listed %s, after two models of its AI ran out of credits", async (place) => {
  await withLimitFixture({ secondClaude: true }, async ({ api, control, refuse }) => {
    refuse({ status: "rejected", resetsAt: Math.floor(Date.now() / 1000) + 86_400, overageDisabledReason: "out_of_credits", isUsingOverage: false, errorCode: "credits_required" });
    const { bot } = await control("new-bot", "--name", "Hazel");
    const sameEngine = { instanceId: "claudeWork", model: "claude-sonnet-5" };
    await api("PATCH", `/api/bots/${bot.id}`, { fallback: place === "first" ? [codex, sameEngine] : [sameEngine, codex] });
    await control("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Remind me to commit");
    expect((await control("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe("settled");
    const messages = await messagesOf(api, bot.activeTaskId);
    expect(messages.findLast((message) => message.role === "bot" && message.kind === "text")).toMatchObject({ text: "done from fake codex" });
    expect(recoveryLines(messages).at(-1)).toMatch(/, Codex is answering\.$/);
  });
}, 120_000);

it("a turn that works on the engine afterwards ends a refusal's hold long before its reset", async () => {
  await withLimitFixture({ codex: false }, async ({ api, control, limit, lift, evidence }) => {
    const resetsAt = Math.floor(Date.now() / 1000) + 11 * 86_400;
    limit(resetsAt);
    const { bot } = await control("new-bot", "--name", "Scout");
    const threadId = bot.activeTaskId;
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Write the report");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    expect((await api("GET", "/api/limit-resets")).engines).toContainEqual(expect.objectContaining({ engine: "claude", blocked: true, resetsAt: resetsAt * 1000 }));

    lift();
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Continue");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    const after = await api("GET", "/api/limit-resets");
    expect(after.engines).not.toContainEqual(expect.objectContaining({ engine: "claude", blocked: true }));
    evidence.push({ after });
  });
}, 120_000);
