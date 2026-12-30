import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { CodexDriver } from "./codex.ts";
import {
  codexUsableModel,
  decodeCodexSelection,
  encodeCodexSelection,
  OFFICIAL_CODEX_PROVIDER,
  readCodexModelCatalog,
  STATIC_CODEX_MODELS,
} from "./codex-catalog.ts";

describe("codexUsableModel", () => {
  it("carries a refused model's turn on the list's default, else its first official row, never a local provider's", () => {
    const list = { default: "gpt-6.1-terra", options: [{ id: "omlx::qwen", label: "qwen" }, { id: "gpt-6.1-terra", label: "T" }, { id: "gpt-6-astra", label: "A" }] };
    expect(codexUsableModel(list, new Set(["gpt-6.2-sol"]))).toBe("gpt-6.1-terra");
    expect(codexUsableModel(list, new Set(["gpt-6.1-terra"]))).toBe("gpt-6-astra");
    expect(codexUsableModel(list, new Set(["gpt-6.1-terra", "gpt-6-astra"]))).toBeUndefined();
  });
});

const scratchDirs: string[] = [];
const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "testing", "fake-codex-app-server.ts");

afterEach(() => {
  for (const dir of scratchDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratchHome(files: Record<string, string>, parent = tmpdir()): string {
  const home = mkdtempSync(join(parent, "tako-codex-catalog-"));
  scratchDirs.push(home);
  const root = join(home, ".codex");
  mkdirSync(root, { recursive: true });
  for (const [relative, body] of Object.entries(files)) {
    const path = join(root, relative);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, body);
  }
  return home;
}

describe("decodeCodexSelection", () => {
  it("forces official rows onto the ChatGPT provider", () => {
    expect(decodeCodexSelection("gpt-5.6-sol")).toEqual({
      model: "gpt-5.6-sol",
      modelProvider: OFFICIAL_CODEX_PROVIDER,
    });
  });

  it("splits provider-encoded custom ids", () => {
    expect(decodeCodexSelection("omlx::Qwen3.6-35B-A3B-bf16:qwen3-5-6-n-r-reasoning")).toEqual({
      model: "Qwen3.6-35B-A3B-bf16:qwen3-5-6-n-r-reasoning",
      modelProvider: "omlx",
    });
  });
});

describe("readCodexModelCatalog", () => {
  it("returns the static cloud fallback when there is no config or CLI probe", async () => {
    expect(await readCodexModelCatalog({ HOME: join(tmpdir(), "tako-codex-missing-home") })).toEqual(
      STATIC_CODEX_MODELS,
    );
  });

  it.each([["chatgpt", "plan-faster"], ["apikey", undefined]])("says which models the installed Codex runs in fast mode, and what that costs signed in by %s", async (auth_mode, cost) => {
    chmodSync(FAKE_CLI, 0o755);
    const home = mkdtempSync(join(tmpdir(), "tako-codex-fast-models-"));
    writeFileSync(join(home, "auth.json"), JSON.stringify({ auth_mode }));
    const { options } = await readCodexModelCatalog(
      { HOME: home, CODEX_HOME: home, PATH: process.env.PATH, FAKE_CODEX_FAST_MODE: "1" }, fetch, FAKE_CLI);
    expect(options.filter((option) => option.fastMode).map((option) => option.id)).toEqual(["gpt-fake-default"]);
    expect(options.find((option) => option.fastMode)?.fastModeCost).toBe(cost);
    expect(options.map((option) => option.id)).toContain("gpt-page-two");
    rmSync(home, { recursive: true, force: true });
  });

  it("uses every visible page from the installed Codex app-server catalog", async () => {
    chmodSync(FAKE_CLI, 0o755);
    const catalog = await readCodexModelCatalog(
      { HOME: join(tmpdir(), "tako-codex-app-server-models"), PATH: process.env.PATH },
      fetch,
      FAKE_CLI,
    );

    expect(catalog).toEqual({
      default: "gpt-fake-default",
      options: [
        { id: "gpt-fake-default", label: "GPT Fake Default" },
        { id: "gpt-page-two", label: "GPT Page Two" },
      ],
    });
  });

  it("appends the configured local model and cached catalog slugs as custom", async () => {
    const home = scratchHome({
      "config.toml": `
model_provider = "omlx"
model = "Qwen3.6-35B-A3B-bf16:qwen3-5-6-n-r-reasoning"

[model_providers.omlx]
name = "oMLX"
base_url = "http://127.0.0.1:9/v1"
`,
      "omlx.config.toml": `
model_provider = "omlx"
model = "GLM-5.2-mxfp4"
`,
      "model-catalogs/omlx-models.json": JSON.stringify({
        models: [{ slug: "GLM-5.2-mxfp4", display_name: "GLM-5.2-mxfp4 (oMLX)" }],
      }),
    });

    const catalog = await readCodexModelCatalog({ HOME: home }, async () => {
      throw new Error("live probe should not be required");
    });

    expect(catalog.default).toBe(encodeCodexSelection("omlx", "Qwen3.6-35B-A3B-bf16:qwen3-5-6-n-r-reasoning"));
    expect(catalog.options.slice(0, STATIC_CODEX_MODELS.options.length)).toEqual(STATIC_CODEX_MODELS.options);
    expect(catalog.options.filter((option) => option.custom).map((option) => option.id)).toEqual([
      encodeCodexSelection("omlx", "Qwen3.6-35B-A3B-bf16:qwen3-5-6-n-r-reasoning"),
      encodeCodexSelection("omlx", "GLM-5.2-mxfp4"),
    ]);
    expect(catalog.options.find((option) => option.id.endsWith("GLM-5.2-mxfp4"))?.label).toBe("GLM-5.2-mxfp4 (oMLX)");
  });

  it("keeps an official-looking model slug bound to its configured local provider", async () => {
    const home = scratchHome({
      "config.toml": `
model_provider = "omlx"
model = "gpt-5.4"

[model_providers.omlx]
name = "oMLX"
`,
    });

    const catalog = await readCodexModelCatalog({ HOME: home });
    const local = encodeCodexSelection("omlx", "gpt-5.4");

    expect(catalog.default).toBe(local);
    expect(catalog.options).toContainEqual({
      id: local,
      label: "GPT-5.4 (oMLX)",
      custom: true,
    });
    // Codex sends gpt-5.4 through oMLX, so the ChatGPT row of the same model is not listed a second time
    expect(catalog.options.map((option) => option.id)).not.toContain("gpt-5.4");
    expect(catalog.options.map((option) => option.id)).toContain("gpt-5.5");
    expect(decodeCodexSelection(catalog.default)).toEqual({
      model: "gpt-5.4",
      modelProvider: "omlx",
    });
  });

  it("lists a model served by the config's own proxy once, under the proxy, and starts on it", async () => {
    const home = scratchHome({
      "config.toml": `
model_provider = "cpa"
model = "gpt-5.5"

[model_providers.cpa]
name = "CLIProxyAPI"
base_url = "http://127.0.0.1:8317/v1"
`,
    });

    const catalog = await readCodexModelCatalog({ HOME: home }, async () =>
      new Response(JSON.stringify({ data: [{ id: "gpt-5.5" }, { id: "gpt-5.4" }] }), { status: 200 }));
    const labels = catalog.options.map((option) => option.label);

    expect(catalog.default).toBe(encodeCodexSelection("cpa", "gpt-5.5"));
    expect(labels.filter((label) => /^GPT-5\.[45]( \(|$)/.test(label))).toEqual(["GPT-5.5 (CLIProxyAPI)", "GPT-5.4 (CLIProxyAPI)"]);
    expect(catalog.options.map((option) => option.id)).toContain("gpt-5.6-sol");
  });

  it.each([
    ["a bearer token", 'experimental_bearer_token = "test-sign-in" # mine', {}, "authorization", "Bearer test-sign-in"],
    ["a header", 'http_headers = { "X-Team" = "a, b", X-Api-Key = "test#sign-in" }', {}, "x-api-key", "test#sign-in"],
    ["a header in a section of its own", '[model_providers.cpa.http_headers]\n"X-Team" = "a, b"\nX-Api-Key = "test#sign-in" # mine', {}, "x-api-key", "test#sign-in"],
    ["a header from the environment in a section of its own", '[model_providers.cpa.env_http_headers]\nX-Api-Key = "PROXY_KEY"', {}, "x-api-key", "from-env"],
    ["a header from the environment", 'env_http_headers = { "X-Api-Key" = "PROXY_KEY" }', {}, "x-api-key", "from-env"],
    ["Codex's own API key", "requires_openai_auth = true", { "auth.json": JSON.stringify({ auth_mode: "apikey", OPENAI_API_KEY: "test-sign-in" }) }, "authorization", "Bearer test-sign-in"],
  ])("lists the Codex models of a proxy that wants %s, and none of its other models", async (_signIn, setting, files, header, expected) => {
    const home = scratchHome({ ...files, "config.toml": `
model_provider = "cpa"
model = "gpt-5.5"

[model_providers.cpa]
base_url = "http://127.0.0.1:8317/v1"
${setting}
` });
    const catalog = await readCodexModelCatalog({ HOME: home, PROXY_KEY: "from-env" }, async (_url, init) =>
      new Headers(init?.headers).get(header) === expected
        ? Response.json({ data: [{ id: "gpt-5.5" }, { id: "gpt-5.4" }, { id: "someone-elses-model" }] })
        : new Response("{}", { status: 401 }));
    expect(catalog.default).toBe("cpa::gpt-5.5");
    expect(catalog.options.filter((option) => option.custom).map((option) => option.id)).toEqual(["cpa::gpt-5.5", "cpa::gpt-5.4"]);
  });

  it("starts on the proxy's row of Codex's default when the settings name a proxy and no model", async () => {
    const home = scratchHome({ "config.toml": `
model_provider = "cpa"

[model_providers.cpa]
base_url = "http://127.0.0.1:8317/v1"
` });
    const catalog = await readCodexModelCatalog({ HOME: home }, async () => Response.json({ data: [{ id: STATIC_CODEX_MODELS.default }] }));
    expect(catalog.default).toBe(`cpa::${STATIC_CODEX_MODELS.default}`);
    expect(catalog.options.map((option) => option.id)).toContain(catalog.default);
  });

  it("keeps every model of a proxy that shows its list without the sign-in from the settings", async () => {
    const home = scratchHome({ "config.toml": `
model_provider = "cpa"
model = "gpt-5.5"

[model_providers.cpa]
base_url = "http://127.0.0.1:8317/v1"
experimental_bearer_token = "test-sign-in"
` });
    const catalog = await readCodexModelCatalog({ HOME: home }, async () => Response.json({ data: [{ id: "someone-elses-model" }] }));
    expect(catalog.options.map((option) => option.id)).toContain("cpa::someone-elses-model");
  });

  it("reads a model and an address that have a comment behind them", async () => {
    const home = scratchHome({ "config.toml": `
model_provider = "omlx" # at home
model = "quick-one" # the quick one

[model_providers.omlx]
base_url = "http://127.0.0.1:9/v1" # the shed
` });
    const asked: string[] = [];
    const catalog = await readCodexModelCatalog({ HOME: home }, async (input) => { asked.push(String(input)); return new Response("{}", { status: 500 }); });
    expect(catalog.default).toBe(encodeCodexSelection("omlx", "quick-one"));
    expect(asked).toContain("http://127.0.0.1:9/v1/models");
  });

  it("keeps a profile's model out of the main settings when the profile's heading has a comment", async () => {
    const home = scratchHome({ "config.toml": `
model_provider = "omlx"
model = "mine"

[model_providers.omlx]
base_url = "http://127.0.0.1:9/v1"

[profiles.work] # office
name = "Work"
base_url = "http://127.0.0.1:10/v1"
` });
    const asked: string[] = [];
    await readCodexModelCatalog({ HOME: home }, async (input) => { asked.push(String(input)); return new Response("{}", { status: 500 }); });
    expect(asked).toContain("http://127.0.0.1:9/v1/models");
  });

  it("honors CODEX_HOME over HOME and merges live /v1/models", async () => {
    const ignored = scratchHome({
      "config.toml": `model_provider = "omlx"\nmodel = "ignored"\n`,
    });
    const parent = mkdtempSync(join(tmpdir(), "tako-codex-home-"));
    scratchDirs.push(parent);
    const codexHome = join(parent, "codex");
    mkdirSync(codexHome, { recursive: true });
    writeFileSync(
      join(codexHome, "config.toml"),
      `
model_provider = "unsloth_api"
model = "unsloth/gemma-4-26B-A4B-it-GGUF"

[model_providers.unsloth_api]
name = "Unsloth Studio"
base_url = "http://127.0.0.1:8888/v1"
env_key = "UNSLOTH_STUDIO_AUTH_TOKEN"
`,
    );

    const catalog = await readCodexModelCatalog(
      { HOME: ignored, CODEX_HOME: codexHome, UNSLOTH_STUDIO_AUTH_TOKEN: "sk-test" },
      async (url, init) => {
        expect(String(url)).toBe("http://127.0.0.1:8888/v1/models");
        expect((init as RequestInit | undefined)?.headers).toMatchObject({ Authorization: "Bearer sk-test" });
        return new Response(JSON.stringify({ data: [{ id: "unsloth/extra-live" }, { id: "bad id" }] }), { status: 200 });
      },
    );

    expect(catalog.options.map((option) => option.id)).toContain(
      encodeCodexSelection("unsloth_api", "unsloth/gemma-4-26B-A4B-it-GGUF"),
    );
    expect(catalog.options.map((option) => option.id)).toContain(encodeCodexSelection("unsloth_api", "unsloth/extra-live"));
    expect(catalog.options.map((option) => option.id)).not.toContain(encodeCodexSelection("omlx", "ignored"));
  });

  it("refuses a relative CODEX_HOME instead of falling back to ~/.codex", async () => {
    const home = scratchHome({
      "config.toml": `
model_provider = "omlx"
model = "leaked-default"

[model_providers.omlx]
name = "oMLX"
base_url = "http://127.0.0.1:9/v1"
`,
    });

    const catalog = await readCodexModelCatalog({ HOME: home, CODEX_HOME: "relative-codex" });

    expect(catalog.default).toBe(STATIC_CODEX_MODELS.default);
    expect(catalog.options.map((option) => option.id)).not.toContain(
      encodeCodexSelection("omlx", "leaked-default"),
    );
  });

  it("refuses a relative user home just like the identity lookup", async () => {
    // Windows cannot express a relative path across different drives.
    const home = scratchHome({
      "config.toml": 'model_provider = "omlx"\nmodel = "relative-home-model"\n[model_providers.omlx]\nname = "Fixture"\nbase_url = "http://127.0.0.1:9/v1"\n',
    }, process.cwd());
    const relativeHome = relative(process.cwd(), home);
    expect(isAbsolute(relativeHome)).toBe(false);
    const catalog = await readCodexModelCatalog({ HOME: relativeHome, USERPROFILE: relativeHome });
    expect(catalog.options.map((option) => option.id)).not.toContain(
      encodeCodexSelection("omlx", "relative-home-model"),
    );
  });

  it("ignores invalid slugs and a default that is not in the catalog", async () => {
    const home = scratchHome({
      "config.toml": `
model_provider = "nope!"
model = "not installed"

[model_providers.omlx]
name = "oMLX"
`,
    });
    const catalog = await readCodexModelCatalog({ HOME: home });
    expect(catalog.default).toBe("gpt-5.6-sol");
    expect(catalog.options.every((option) => !option.custom)).toBe(true);
  });
});

describe("CodexDriver catalog", () => {
  it("loads the config catalog when the instance is created", async () => {
    chmodSync(FAKE_CLI, 0o755);
    const home = scratchHome({
      "config.toml": `
model_provider = "omlx"
model = "MiniMax-M3-4bit"

[model_providers.omlx]
name = "oMLX"
`,
    });
    const instance = await CodexDriver.create({
      instanceId: "codex-catalog",
      displayName: "Codex",
      environment: { HOME: home, USERPROFILE: home },
      enabled: true,
      config: { ...CodexDriver.defaultConfig(), cli: FAKE_CLI },
    });
    try {
      expect(instance.models.options.some((option) => option.id === "omlx::MiniMax-M3-4bit" && option.custom)).toBe(true);
    } finally {
      await instance.dispose();
    }
  });
});
