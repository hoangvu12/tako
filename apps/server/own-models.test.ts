import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import { parseBackups, withOfferedLevel, withOwnModels } from "./own-models.ts";
import { sanitizeInput } from "./routine-input.ts";
import type { RoutineInput } from "./routines.ts";
import { Store } from "./store.ts";

const claude = { instanceId: "claude", model: "claude-sonnet-5", effort: "high" as const };
const codex = { instanceId: "codex", model: "gpt-6" };
const gemini = { instanceId: "gemini", model: "gemini-3-pro" };
const here = (instanceId: string) => instanceId !== "gone";
const refusal = (backup: { instanceId: string }) => here(backup.instanceId) ? undefined : "not here";

describe("a conversation's or routine's own AI and backups", () => {
  const bot = { id: "kai", modelSelection: claude, fallback: [codex] };

  it("follow the bot when it set none", () => {
    expect(withOwnModels(bot, null, here)).toBe(bot);
    expect(withOwnModels(bot, {}, here)).toEqual(bot);
  });

  it("win over the bot's, an empty list meaning No backup", () => {
    expect(withOwnModels(bot, { fallback: [gemini] }, here).fallback).toEqual([gemini]);
    expect(withOwnModels(bot, { fallback: [] }, here).fallback).toEqual([]);
    expect(withOwnModels(bot, { modelSelection: codex }, here).modelSelection).toEqual(codex);
  });

  it("keep the bot's AI when its own engine is gone, and the bot's effort when it names the bot's own model", () => {
    expect(withOwnModels(bot, { modelSelection: { instanceId: "gone", model: "x" } }, here).modelSelection).toEqual(claude);
    expect(withOwnModels(bot, { modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } }, here).modelSelection).toEqual(claude);
  });

  it("are read as at most five, in order, without repeats, on engines that are here", () => {
    expect(parseBackups([codex, codex, gemini])).toEqual({ ok: true, backups: [codex, gemini] });
    expect(parseBackups([{ instanceId: "gone", model: "x" }], refusal)).toMatchObject({ ok: false });
    expect(parseBackups([codex, codex, codex, codex, codex, codex])).toMatchObject({ ok: false });
    expect(parseBackups([{ instanceId: "codex" }])).toMatchObject({ ok: false });
    expect(parseBackups("codex")).toMatchObject({ ok: false });
  });

  it("each keep a thinking level of their own, one kind at a time", () => {
    const thinking = { ...codex, effort: "high" }, named = { ...gemini, variant: "deep" };
    expect(parseBackups([thinking, named])).toEqual({ ok: true, backups: [thinking, named] });
    expect(parseBackups([{ ...codex, effort: "extreme" }])).toMatchObject({ ok: false });
    expect(parseBackups([{ ...codex, effort: "high", variant: "deep" }])).toMatchObject({ ok: false });
  });

  it("answer without a level their engine stopped taking", () => {
    expect(withOfferedLevel({ ...codex, effort: "max" }, { effortLevels: ["low"] })).toEqual(codex);
    expect(withOfferedLevel({ ...codex, effort: "low" }, { effortLevels: ["low"] })).toEqual({ ...codex, effort: "low" });
    expect(withOfferedLevel({ ...gemini, variant: "deep" }, undefined)).toEqual(gemini);
  });
});

describe("a routine's own AI", () => {
  const base = { name: "Morning", prompt: "Check mail", botId: "b1", schedule: { type: "interval", everyMinutes: 60 } };
  const clean = (extra: object) => sanitizeInput({ ...base, ...extra } as unknown as RoutineInput, Date.now());

  it("keeps the AI and backups it was given, and none when it was given none", () => {
    expect(clean({ modelSelection: codex, fallback: [gemini] })).toMatchObject({ modelSelection: codex, fallback: [gemini] });
    expect(clean({ fallback: [] }).fallback).toEqual([]);
    const plain = clean({ modelSelection: null, fallback: null });
    expect(plain.modelSelection).toBeUndefined();
    expect(plain.fallback).toBeUndefined();
  });

  it("refuses an AI it cannot read with 400", () => {
    expect(() => clean({ modelSelection: { instanceId: "codex" } })).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => clean({ fallback: [{}] })).toThrow(expect.objectContaining({ status: 400 }));
  });
});

describe("a conversation's own backups in the store", () => {
  beforeEach(() => { rmSync(DATA_DIR, { recursive: true, force: true }); });

  it("stand in for the bot's in that conversation only, kept across a restart, until it follows the bot again", () => {
    const store = new Store(() => claude);
    const bot = store.createBot({}, { seedMessages: false });
    store.patchBot(bot.id, { fallback: [codex] });
    const first = bot.threadId;
    const second = store.createTask(bot.id, "Second")!;
    store.patchTask(bot.id, second.threadId, { fallback: [gemini] });
    expect(store.projectBotForTask(bot.id, second.threadId)?.fallback).toEqual([gemini]);
    expect(store.projectBotForTask(bot.id, first)?.fallback).toEqual([codex]);
    const reloaded = new Store(() => claude);
    expect(reloaded.projectBotForTask(bot.id, second.threadId)?.fallback).toEqual([gemini]);
    reloaded.patchTask(bot.id, second.threadId, { fallback: [] });
    expect(reloaded.projectBotForTask(bot.id, second.threadId)?.fallback).toEqual([]);
    reloaded.patchTask(bot.id, second.threadId, { fallback: undefined });
    expect(reloaded.projectBotForTask(bot.id, second.threadId)?.fallback).toEqual([codex]);
  });
});
