import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { removeTempDir } from "./testing/cleanup.ts";
import { CONTINUE_AT_NORMAL_SPEED } from "./turn-fallback.ts";
import { findAction } from "./action-catalog/index.ts";
import { fixture, jsonl } from "./testing/delta-context-fixture.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const FAST = "gpt-fake-default";
const PLAIN = "gpt-page-two";
const on = (instanceId: string, model: string, extra: object = {}) => ({ instanceId, model, ...extra });

it("runs a bot at the speed the person chose, after a restart too, and says no speed until they chose one", () => fixture(async (f) => {
  const bot = async () => (await f.api("/api/bots")).bots.find((one: any) => one.id === f.chief.id);
  const choose = (modelSelection: object) => f.api(`/api/bots/${f.chief.id}`, { modelSelection }, "PATCH");
  const tierOfNextTurn = async (words: string) => {
    f.plan[f.chief.id] = { reply: "Done" };
    await f.send(words);
    await f.wait();
    return f.codexCalls().findLast((call: any) => call.method === "turn/start").params.serviceTier;
  };
  await expect.poll(async () => (await f.api("/api/instances")).instances.find((one: any) => one.instanceId === "codex").models.options
    .filter((option: any) => option.fastMode).map((option: any) => option.id), { timeout: 20_000 }).toEqual([FAST]);

  await choose(on("codex", FAST));
  expect(await tierOfNextTurn("Zero")).toBeUndefined();

  await choose(on("codex", FAST, { fastMode: true }));
  expect(await tierOfNextTurn("One")).toBe("priority");

  await f.restart(() => {});
  expect((await bot()).modelSelection).toEqual(on("codex", FAST, { fastMode: true }));
  expect(await tierOfNextTurn("Two")).toBe("priority");

  await choose(on("codex", FAST));
  await f.restart(() => {});
  expect(await tierOfNextTurn("Three")).toBe("default");

  await choose(on("codex", PLAIN, { fastMode: true }));
  expect((await bot()).modelSelection).toEqual(on("codex", PLAIN));
  expect(await tierOfNextTurn("Four")).toBeUndefined();

  await f.selectModel(FAST, { fastMode: true });
  expect((await bot()).modelSelection).toEqual(on("codex", PLAIN));
  expect(await tierOfNextTurn("Five")).toBe("priority");
}, { codex: { FAKE_CODEX_FAST_MODE: "1", FAKE_CODEX_DUMP_TURNS_ONLY: "1" } }), hostTimeout(120_000));

it("keeps fast mode to the bot the person switched it on for, whatever the default model or another bot asks", () => fixture(async (f) => {
  const fast = on("codex", FAST, { fastMode: true });
  await f.api(`/api/bots/${f.chief.id}`, { modelSelection: fast }, "PATCH");
  await f.api("/api/config", { defaultModelSelection: fast }, "PATCH");
  expect((await f.api("/api/config")).defaultModelSelection).toEqual(on("codex", FAST));
  await expect(f.api("/api/config", { newBots: { fastMode: true } }, "PATCH")).rejects.toThrow("newBots");
  expect((await f.api("/api/bots", { name: "Later" })).bot.modelSelection).toEqual(on("codex", FAST));
  const { bots } = await f.api("/api/bots");
  expect(bots.filter((bot: any) => bot.modelSelection.fastMode).map((bot: any) => bot.id)).toEqual([f.chief.id]);
  for (const id of ["bot.create", "bot.set-model", "thread.set-model"]) {
    const input = { id: f.lead.id, threadId: f.lead.activeTaskId, name: "Made by a bot" };
    expect(findAction(id)!.input.safeParse({ ...input, modelSelection: fast }).success).toBe(false);
  }
}, { codex: { FAKE_CODEX_FAST_MODE: "1", FAKE_CODEX_DUMP_TURNS_ONLY: "1" } }), hostTimeout(90_000));

it("runs a saved fast mode at normal speed once the account no longer has it", async () => {
  const folder = mkdtempSync(join(tmpdir(), "tako-fast-gone-"));
  const controls = join(folder, "controls.ndjson"), listed = join(folder, "models.json");
  const list = (supportsFastMode?: true) => writeFileSync(listed, JSON.stringify([{ value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable 5.2", supportsFastMode }]));
  list(true);
  await fixture(async (f) => {
    await f.api("/api/instances/refresh-models", { instanceIds: ["claude"] });
    await f.api(`/api/bots/${f.chief.id}`, { modelSelection: on("claude", "claude-fable-5-2", { fastMode: true }) }, "PATCH");
    list();
    await f.api("/api/instances/refresh-models", { instanceIds: ["claude"] });
    expect(await offer(f, "claude", "claude-fable-5-2")).not.toHaveProperty("fastMode");
    f.plan[f.chief.id] = { reply: "Still here" };
    await f.send("Hello");
    await f.wait();
    expect(JSON.stringify(await f.messages())).toContain("Still here");
    expect(jsonl(controls).some((frame: any) => frame.request?.settings?.fastMode === true)).toBe(false);
  }, { env: { FAKE_CLAUDE_VERSION: "2.1.354", FAKE_CLAUDE_CONTROL_LOG: controls, FAKE_CLAUDE_MODELS_FILE: listed } });
  await removeTempDir(folder);
}, hostTimeout(90_000));

it("switches a running Claude bot to fast mode and back", async () => {
  const folder = mkdtempSync(join(tmpdir(), "tako-fast-mode-"));
  const controls = join(folder, "controls.ndjson");
  const listed = join(folder, "models.json");
  writeFileSync(listed, JSON.stringify([{ value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable 5.2", supportsFastMode: true }]));
  await fixture(async (f) => {
    const { instances } = await f.api("/api/instances/refresh-models", { instanceIds: ["claude"] });
    expect(instances.find((one: any) => one.instanceId === "claude").models.options.find((option: any) => option.id === "claude-fable-5-2").fastMode).toBe(true);
    for (const fastMode of [true, false]) {
      await f.api(`/api/bots/${f.chief.id}`, { modelSelection: on("claude", "claude-fable-5-2", { fastMode }) }, "PATCH");
      f.plan[f.chief.id] = { reply: "Done" };
      await f.send(`Fast mode ${fastMode}`);
      await f.wait();
    }
    const speeds = jsonl(controls).filter((frame: any) => frame.request?.subtype === "apply_flag_settings").map((frame: any) => frame.request.settings.fastMode);
    expect(speeds).toEqual([true, null]);
  }, { env: { FAKE_CLAUDE_VERSION: "2.1.354", FAKE_CLAUDE_CONTROL_LOG: controls, FAKE_CLAUDE_MODELS_FILE: listed } });
  await removeTempDir(folder);
}, hostTimeout(90_000));

const offer = async (f: any, instanceId: string, model: string) => (await f.api("/api/instances")).instances
  .find((one: any) => one.instanceId === instanceId).models.options.find((option: any) => option.id === model);

it.each([["before it began", "0"], ["halfway", "1"]])("answers at normal speed when Codex refuses fast mode %s, and says it is not available", async (_, late) => {
  const folder = mkdtempSync(join(tmpdir(), "tako-fast-refused-"));
  const refusal = join(folder, "refusal.txt");
  writeFileSync(refusal, "unexpected status 403 Forbidden: Fast mode is not available on your plan.");
  await fixture(async (f) => {
    await expect.poll(async () => (await offer(f, "codex", FAST))?.fastMode, { timeout: 20_000 }).toBe(true);
    await f.api(`/api/bots/${f.chief.id}`, { modelSelection: on("codex", FAST, { fastMode: true }) }, "PATCH");
    f.plan[f.chief.id] = { reply: "Here you go" };
    await f.send("Help me");
    await f.wait();
    const turns = () => f.codexCalls().filter((call: any) => call.method === "turn/start").map((call: any) => call.params);
    expect(turns().at(-1).serviceTier).toBe("default");
    expect(JSON.stringify(turns().at(-1).input).includes(JSON.stringify(CONTINUE_AT_NORMAL_SPEED).slice(1, -1))).toBe(late === "1");
    const said = JSON.stringify(await f.messages());
    expect(said).toContain("Here you go");
    expect(said).not.toContain("not available on your plan");
    expect(await offer(f, "codex", FAST)).not.toHaveProperty("fastMode");

    await f.send("And again");
    await f.wait();
    expect(turns().filter((turn: any) => turn.serviceTier === "priority").length).toBeLessThanOrEqual(1);
    expect(turns().at(-1).serviceTier).toBe("default");
    expect((await f.api("/api/bots")).bots.find((one: any) => one.id === f.chief.id).modelSelection.fastMode).toBe(true);
  }, { codex: { FAKE_CODEX_FAST_MODE: "1", FAKE_CODEX_DUMP_TURNS_ONLY: "1", FAKE_CODEX_REFUSE_FAST_MODE: refusal, FAKE_CODEX_REFUSE_FAST_MODE_LATE: late } });
  await removeTempDir(folder);
}, hostTimeout(90_000));

it.each(["API Error: 403 Fast mode is not available on your plan.", "off", "credits"])("answers at normal speed when Claude meets fast mode with %j, and says it is not available", async (refusal) => {
  const folder = mkdtempSync(join(tmpdir(), "tako-fast-refused-"));
  const refused = join(folder, "refusal.txt"), listed = join(folder, "models.json"), controls = join(folder, "controls.ndjson");
  writeFileSync(listed, JSON.stringify([{ value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable 5.2", supportsFastMode: true }]));
  await fixture(async (f) => {
    await f.api("/api/instances/refresh-models", { instanceIds: ["claude"] });
    await f.api(`/api/bots/${f.chief.id}`, { modelSelection: on("claude", "claude-fable-5-2", { fastMode: true }) }, "PATCH");
    const ask = async (words: string) => { f.plan[f.chief.id] = { reply: `Answer to ${words}` }; await f.send(words); await f.wait(); };
    await ask("one");
    expect(await offer(f, "claude", "claude-fable-5-2")).toMatchObject({ fastMode: true, fastModeCost: "usage-credits" });
    writeFileSync(refused, refusal);
    await ask("two");
    const after = await offer(f, "claude", "claude-fable-5-2");
    expect(after).not.toHaveProperty("fastMode");
    expect(after).not.toHaveProperty("fastModeCost");
    await ask("three");
    const said = JSON.stringify(await f.messages());
    for (const words of ["one", "two", "three"]) expect(said).toContain(`Answer to ${words}`);
    expect(said).not.toContain("API Error");
    const speeds = jsonl(controls).filter((frame: any) => frame.request?.subtype === "apply_flag_settings").map((frame: any) => frame.request.settings.fastMode);
    expect(speeds.filter((speed: unknown) => speed === true)).toHaveLength(1);
  }, { env: { FAKE_CLAUDE_VERSION: "2.1.354", FAKE_CLAUDE_CONTROL_LOG: controls, FAKE_CLAUDE_MODELS_FILE: listed, FAKE_CLAUDE_REFUSE_FAST_MODE: refused } });
  await removeTempDir(folder);
}, hostTimeout(90_000));
