// What crosses from the launching shell into a fixture server: only what a
// test scripted on purpose. A real OpenAI key must never reach a fixture that
// could send it to OpenAI.
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vite-plus/test";

import { verificationServerArgs, verificationServerEnvironment } from "./control-tako.ts";

const childEnv = (parentEnv: NodeJS.ProcessEnv) => verificationServerEnvironment(parentEnv, join(tmpdir(), "tako-fixture-env"), 9100);

it("keeps the home and every login folder beside the data folder only for its explicit switch, so a workspace backup can run", () => {
  const dir = join(tmpdir(), "tako-fixture-env");
  const outside = childEnv({ TAKO_VERIFY_HOME_OUTSIDE: "1" });
  for (const key of ["HOME", "USERPROFILE", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "APPDATA", "LOCALAPPDATA", "HERMES_HOME"]) expect(outside[key]!.startsWith(`${dir}-home`), key).toBe(true);
  expect(outside.TAKO_DATA_DIR).toBe(dir);
  expect(childEnv({}).HOME).toBe(dir);
});

it("loads the isolated VPS idle clock only for its explicit fixture switch", () => {
  const enabled = childEnv({ TAKO_TEST_VPS_IDLE_CLOCK: "1" });
  expect(enabled.TAKO_TEST_VPS_IDLE_CLOCK).toBe("1");
  expect(verificationServerArgs(enabled).some((arg) => arg.endsWith("vps-idle-clock-hooks.mjs"))).toBe(true);
  for (const value of [undefined, "true", "0"]) {
    const disabled = childEnv({ TAKO_TEST_VPS_IDLE_CLOCK: value });
    expect(disabled).not.toHaveProperty("TAKO_TEST_VPS_IDLE_CLOCK");
    expect(verificationServerArgs(disabled).some((arg) => arg.endsWith("vps-idle-clock-hooks.mjs"))).toBe(false);
  }
});

it("loads the no-container native browser guard only for its explicit fixture switch", () => {
  const enabled = childEnv({ TAKO_TEST_LOCAL_BROWSER_GUARD: "1" });
  expect(enabled.TAKO_TEST_LOCAL_BROWSER_GUARD).toBe("1");
  expect(verificationServerArgs(enabled).some((arg) => arg.endsWith("local-browser-guard.mjs"))).toBe(true);
  for (const value of [undefined, "true", "0"]) {
    const disabled = childEnv({ TAKO_TEST_LOCAL_BROWSER_GUARD: value });
    expect(disabled).not.toHaveProperty("TAKO_TEST_LOCAL_BROWSER_GUARD");
    expect(verificationServerArgs(disabled).some((arg) => arg.endsWith("local-browser-guard.mjs"))).toBe(false);
  }
});

describe("a fixture driven from a real browser", () => {
  it("trusts this machine's browsers as `pnpm dev` does, unless the caller tests the sign-in", () => {
    expect(childEnv({}).TAKO_DEV_TRUST_LOCAL_BROWSER).toBe("1");
    expect(childEnv({ TAKO_DEV_TRUST_LOCAL_BROWSER: "0" })).not.toHaveProperty("TAKO_DEV_TRUST_LOCAL_BROWSER");
  });
});

describe("the fixture's fake engine knobs", () => {
  it("lets the Claude fake's knobs and the Codex fake's background-call knobs cross, and nothing else", () => {
    const env = childEnv({
      FAKE_CLAUDE_TEXT_ROUTES: "/tmp/routes.json", FAKE_CODEX_TEXT_ROUTES: "/tmp/codex-routes.json", FAKE_CODEX_TEXT_LOG: "/tmp/codex.jsonl",
      FAKE_CODEX_MODE: "approval", FAKE_CODEX_DUMP: "/tmp/codex-dump.json", SOME_SECRET: "x",
    });
    expect(env).toMatchObject({ FAKE_CLAUDE_TEXT_ROUTES: "/tmp/routes.json", FAKE_CODEX_TEXT_ROUTES: "/tmp/codex-routes.json", FAKE_CODEX_TEXT_LOG: "/tmp/codex.jsonl" });
    for (const key of ["FAKE_CODEX_MODE", "FAKE_CODEX_DUMP", "SOME_SECRET"]) expect(env, key).not.toHaveProperty(key);
  });
});

describe("the fixture's call environment", () => {
  const standIn = { TAKO_DEEPGRAM_AGENT_URL: "ws://127.0.0.1:4100/v1/agent/converse", TAKO_DEEPGRAM_API: "http://127.0.0.1:4100/v1" };
  it("passes a stand-in voice service on this computer and its key through", () => {
    expect(childEnv({ ...standIn, TAKO_DEEPGRAM_API_KEY: "stand-in" })).toMatchObject({ ...standIn, TAKO_DEEPGRAM_API_KEY: "stand-in" });
    expect(childEnv(standIn)).toMatchObject(standIn);
    expect(childEnv(standIn)).not.toHaveProperty("TAKO_DEEPGRAM_API_KEY");
  });

  it("never lets a key cross without a stand-in for both of its addresses", () => {
    for (const other of [
      { TAKO_DEEPGRAM_AGENT_URL: "wss://agent.deepgram.com/v1/agent/converse" }, { TAKO_DEEPGRAM_API: "https://api.deepgram.com/v1" },
      { TAKO_DEEPGRAM_AGENT_URL: "ws://192.0.2.1:4100/v1/agent/converse" }, { TAKO_DEEPGRAM_AGENT_URL: "" }, { TAKO_DEEPGRAM_API: "" },
    ]) {
      const env = childEnv({ ...standIn, ...other, TAKO_DEEPGRAM_API_KEY: "real" });
      for (const name of ["TAKO_DEEPGRAM_AGENT_URL", "TAKO_DEEPGRAM_API", "TAKO_DEEPGRAM_API_KEY"]) expect(env, JSON.stringify(other)).not.toHaveProperty(name);
    }
    expect(childEnv({ TAKO_DEEPGRAM_API_KEY: "real" })).not.toHaveProperty("TAKO_DEEPGRAM_API_KEY");
  });
});

describe("the fixture's treg stand-in", () => {
  it("passes only a loopback treg stub through", () => {
    expect(childEnv({ TAKO_TREG_URL: " http://127.0.0.1:4300 " })).toMatchObject({ TAKO_TREG_URL: "http://127.0.0.1:4300" });
    for (const url of ["https://treg.to", "http://localhost:4300", "http://127.0.0.1:4300/x", ""]) expect(childEnv({ TAKO_TREG_URL: url }), url).not.toHaveProperty("TAKO_TREG_URL");
  });
});
