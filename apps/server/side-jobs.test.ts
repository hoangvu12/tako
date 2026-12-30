import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { DATA_DIR, loadConfig, parseConfigPatch, parseStoredConfig } from "./config.ts";
import { helperSelection } from "./side-jobs.ts";

describe("the helper setting", () => {
  const file = join(DATA_DIR, "config.json");
  beforeEach(() => {
    mkdirSync(DATA_DIR, { recursive: true });
    rmSync(file, { force: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(file, { force: true });
  });

  it("is unset by default, and needs an instance before a model means anything", () => {
    expect(helperSelection({})).toBeNull();
    expect(helperSelection({ helper: {} })).toBeNull();
    expect(helperSelection({ helper: { instanceId: "  " } })).toBeNull();
    expect(helperSelection({ helper: { model: "claude-haiku-4-5" } })).toBeNull();
    expect(helperSelection({ helper: { instanceId: " claude " } })).toEqual({ instanceId: "claude" });
    expect(helperSelection({ helper: { instanceId: "openrouter", model: " openai/gpt-5.4-mini " } })).toEqual({ instanceId: "openrouter", model: "openai/gpt-5.4-mini" });
  });

  it("is off altogether when its model could not be a model id, rather than quietly using another model", () => {
    // a model id reaches a CLI's argument list, so it never starts with a dash or holds a space
    for (const model of ["--dangerously-skip-permissions", "two words", "line\nbreak"]) {
      expect(helperSelection({ helper: { instanceId: "claude", model } }), model).toBeNull();
    }
  });

  it("is read from config.json, with TAKO_HELPER_INSTANCE and TAKO_HELPER_MODEL winning", () => {
    expect(helperSelection(loadConfig())).toBeNull();
    writeFileSync(file, JSON.stringify({ helper: { instanceId: "claude", model: "claude-haiku-4-5" } }));
    expect(helperSelection(loadConfig())).toEqual({ instanceId: "claude", model: "claude-haiku-4-5" });
    vi.stubEnv("TAKO_HELPER_INSTANCE", "openrouter");
    vi.stubEnv("TAKO_HELPER_MODEL", "openai/gpt-5.4-mini");
    expect(helperSelection(loadConfig())).toEqual({ instanceId: "openrouter", model: "openai/gpt-5.4-mini" });
    vi.stubEnv("TAKO_HELPER_INSTANCE", "");
    expect(helperSelection(loadConfig())).toBeNull();
  });

  it("can be set from the environment alone", () => {
    vi.stubEnv("TAKO_HELPER_INSTANCE", "claude");
    expect(helperSelection(loadConfig())).toEqual({ instanceId: "claude" });
    expect(helperSelection({}, { TAKO_HELPER_INSTANCE: "openrouter", TAKO_HELPER_MODEL: "openai/gpt-5.4-mini" })).toEqual({ instanceId: "openrouter", model: "openai/gpt-5.4-mini" });
    expect(helperSelection({}, { TAKO_HELPER_MODEL: "claude-haiku-4-5" })).toBeNull();
    expect(helperSelection({ helper: { instanceId: "claude" } }, { TAKO_HELPER_MODEL: "--print" })).toBeNull();
  });

  it("is not something a settings request can switch on, and a mistyped entry never costs the rest of the file", () => {
    expect(parseConfigPatch({ helper: { instanceId: "claude" }, language: "en" })).toEqual({ language: "en" });
    expect(parseStoredConfig({ helper: { instanceId: "claude" } })).toEqual({ helper: { instanceId: "claude" } });
    expect(parseStoredConfig({ helper: "claude", language: "en" })).toEqual({ language: "en" });
    expect(parseStoredConfig({ helper: { instanceId: 7 }, language: "en" })).toEqual({ language: "en" });
  });
});

