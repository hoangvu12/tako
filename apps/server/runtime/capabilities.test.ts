import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

import { BUILT_IN_DRIVERS } from "../drivers/builtIn.ts";
import { ENGINE_KINDS, engineCapabilities, replaysTranscriptNatively, type EngineCapabilities } from "./capabilities.ts";

const chat: EngineCapabilities = { resume: false, stepCap: 64, subagents: false };
const bare: EngineCapabilities = { resume: true, subagents: false };

const EXPECTED: Record<string, EngineCapabilities> = {
  claudeAgent: bare,
  codex: bare,
  piAgent: bare,
  antigravityAgent: bare,
  grokAgent: bare,
  geminiAgent: bare,
  kimiAgent: bare,
  droidAgent: bare,
  cursorAgent: bare,
  museCode: bare,
  opencodeGo: bare,
  qwenAgent: bare,
  hermesAgent: bare,
  deepseekAgent: bare,
  clineAgent: bare,
  copilotAgent: bare,
  customAcp: bare,
  "openai-compat": chat,
  grok: chat,
  minimax: chat,
  mistral: chat,
  cerebras: chat,
  groq: chat,
  greenference: chat,
  meta: chat,
};

describe("engineCapabilities", () => {
  it("has a row for every registered driver, and no row without a driver", () => {
    const registered = BUILT_IN_DRIVERS.map((driver) => driver.driverKind);
    expect(registered.length).toBeGreaterThan(0);
    for (const kind of registered) {
      expect(ENGINE_KINDS, `${kind} is registered in apps/server/drivers/builtIn.ts but has no row in apps/server/runtime/capabilities.ts`).toContain(kind);
      expect(Object.hasOwn(EXPECTED, kind), `${kind} is registered but this test has no expected row for it`).toBe(true);
    }
    for (const kind of ENGINE_KINDS) expect(registered, `${kind} has a capability row but no registered driver`).toContain(kind);
  });

  it.each(Object.entries(EXPECTED))("%s", (kind, expected) => {
    expect(engineCapabilities(kind)).toEqual(expected);
  });

  it("answers conservatively for an unknown or absent engine", () => {
    const none: EngineCapabilities = { resume: false, subagents: false };
    expect(engineCapabilities(undefined)).toEqual(none);
    expect(engineCapabilities("someFutureEngine")).toEqual(none);
    expect(engineCapabilities("constructor")).toEqual(none);
    expect(engineCapabilities("__proto__")).toEqual(none);
  });

  it("keeps the chat family's step cap equal to MAX_CHAT_ROUNDS in openai-chat.ts", () => {
    const source = readFileSync(new URL("../drivers/openai-chat.ts", import.meta.url), "utf8");
    const found = /^const MAX_CHAT_ROUNDS = (\d+);/m.exec(source);
    expect(found, "MAX_CHAT_ROUNDS moved or was renamed; update apps/server/runtime/capabilities.ts").not.toBeNull();
    expect(engineCapabilities("openai-compat").stepCap).toBe(Number(found![1]));
  });
});

describe("replaysTranscriptNatively", () => {
  const root = fileURLToPath(new URL("../drivers/", import.meta.url));
  const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(join(dir, entry.name))
      : entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [join(dir, entry.name)] : []);
  const chatKinds = sources(root).flatMap((file) => {
    const text = readFileSync(file, "utf8");
    if (!text.includes("createOpenAIChatRuntime(")) return [];
    const kind = /driverKind: "([^"]+)"/.exec(text)?.[1] ?? /DRIVER_KIND = "([^"]+)"/.exec(text)?.[1];
    expect(kind, `${file} calls createOpenAIChatRuntime but declares no readable driverKind`).toBeDefined();
    return [kind!];
  });

  it("is true for every driver built on createOpenAIChatRuntime, and for no other", () => {
    for (const kind of BUILT_IN_DRIVERS.map((driver) => driver.driverKind)) {
      expect(replaysTranscriptNatively(kind), kind).toBe(chatKinds.includes(kind));
    }
    expect(replaysTranscriptNatively("someFutureEngine")).toBe(false);
    expect(replaysTranscriptNatively(undefined)).toBe(false);
  });
});
