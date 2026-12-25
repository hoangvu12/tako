import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { ProviderInstance } from "../../contracts.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { recordEvents, type EventRecorder } from "../../testing/events.ts";
import { forgetToolCountLimits } from "../../tool-count-limit.ts";
import { resetFreeLadder } from "./free-ladder.ts";
import { createOpenCodeDriver, resetOpenCodeModelCache } from "./opencode-go.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const FAKE_CLI = join(HERE, "..", "..", "testing", "fake-acp-cli.ts");
const FAKE_MCP = join(HERE, "..", "..", "testing", "fake-mcp-server.ts");

const fixtures: Array<{ scratch: string; instance: ProviderInstance; recorder: EventRecorder }> = [];
afterEach(async () => {
  for (const entry of fixtures.splice(0)) {
    entry.recorder.stop();
    await entry.instance.dispose();
    await removeTempDir(entry.scratch);
  }
  resetOpenCodeModelCache();
  resetFreeLadder();
  forgetToolCountLimits();
});

async function open(driver: ReturnType<typeof createOpenCodeDriver>, instanceId: string, environment: (scratch: string) => Record<string, string>) {
  const scratch = mkdtempSync(join(tmpdir(), "tako-opencode-cloud-"));
  const instance = await driver.create({
    instanceId, displayName: instanceId, enabled: true,
    config: { cli: FAKE_CLI, fullAuto: false, workspace: scratch },
    environment: { HOME: scratch, USERPROFILE: scratch, XDG_CONFIG_HOME: scratch, XDG_DATA_HOME: join(scratch, "data"), ...environment(scratch) },
  });
  const recorder = recordEvents(instance.adapter);
  fixtures.push({ scratch, instance, recorder });
  const run = async (threadId: string, input: Record<string, unknown> = {}) => {
    const { turnId } = await instance.adapter.sendTurn({ threadId, text: "hello", ...input });
    const done = await recorder.until((event) => event.type === "turn.completed" && event.turnId === turnId, 30_000);
    return { done, events: recorder.events.filter((event) => event.turnId === turnId) };
  };
  return { scratch, run };
}

describe("a model that takes a limited number of tools", () => {
  const toolsFile = (scratch: string, name: string, count: number) => {
    const file = join(scratch, `${name}.json`);
    writeFileSync(file, JSON.stringify(Array.from({ length: count }, (_, index) => ({ name: `${name}_${index}`, inputSchema: { type: "object", properties: {} } }))));
    return { command: process.execPath, args: ["--experimental-strip-types", FAKE_MCP], env: { FAKE_MCP_TOOLS_FILE: file } };
  };
  const prompts = (scratch: string) => readFileSync(join(scratch, "rpc.jsonl"), "utf8").trim().split("\n")
    .map((line) => (JSON.parse(line) as { method: string }).method).filter((method) => method.startsWith("session/prompt"));

  it("retries a refused turn once with every server's list trimmed to fit, then starts the next turn trimmed", async () => {
    const f = await open(createOpenCodeDriver(async () => ({ default: "", options: [] })), "opencodeGo", (scratch) => ({
      FAKE_ACP_MODELS: "opencode/beam-free", FAKE_ACP_TOOL_LIMIT: "30", FAKE_ACP_RPC_APPEND_FILE: join(scratch, "rpc.jsonl"),
    }));
    const custom = { big: toolsFile(f.scratch, "big", 40), small: toolsFile(f.scratch, "small", 10) };
    const first = await f.run("t-limit", { model: "opencode/beam-free", integrations: { custom } });
    expect(first.done).toMatchObject({ ok: true });
    expect(first.events.filter((event) => event.type === "turn.started")).toHaveLength(1);
    expect(first.events.some((event) => event.type === "runtime.error")).toBe(false);
    // 30 less OpenCode's own 24 leaves 6, three for each server.
    expect(first.events.find((event) => event.type === "item.completed")).toMatchObject({ text: "tools: big=3,small=3" });
    expect(prompts(f.scratch)).toEqual(["session/prompt", "session/prompt.tool-limit", "session/prompt"]);

    const next = await f.run("t-limit-2", { model: "opencode/beam-free", integrations: { custom } });
    expect(next.done).toMatchObject({ ok: true });
    expect(prompts(f.scratch)).toHaveLength(4);
  });

  it("still runs when OpenCode's own tools outnumber its estimate: a bot with 300 app tools keeps its browser first", async () => {
    const f = await open(createOpenCodeDriver(async () => ({ default: "", options: [] })), "opencodeGo", (scratch) => ({
      FAKE_ACP_MODELS: "opencode/beam-free", FAKE_ACP_TOOL_LIMIT: "128", FAKE_ACP_ENGINE_TOOLS: "60", FAKE_ACP_RPC_APPEND_FILE: join(scratch, "rpc.jsonl"),
    }));
    const browser = toolsFile(f.scratch, "browser", 20);
    const custom = { apps: toolsFile(f.scratch, "apps", 300) };
    const first = await f.run("t-own-tools", { model: "opencode/beam-free", integrations: { browser, custom } });
    expect(first.done).toMatchObject({ ok: true });
    expect(first.events.some((event) => event.type === "runtime.error")).toBe(false);
    // 104 left the browser 20 and the apps 72, which OpenCode's 60 own tools overran; half of that fits.
    expect(first.events.find((event) => event.type === "item.completed")).toMatchObject({ text: "tools: browser=20,apps=20" });
    expect(prompts(f.scratch)).toEqual(["session/prompt", "session/prompt.tool-limit", "session/prompt", "session/prompt.tool-limit", "session/prompt"]);

    const next = await f.run("t-own-tools-2", { model: "opencode/beam-free", integrations: { browser, custom } });
    expect(next.done).toMatchObject({ ok: true });
    expect(prompts(f.scratch)).toHaveLength(6);
  });

  it("asks each free model once per tool list, never one that already gave no reply", async () => {
    const free = ["opencode/alpha-free", "opencode/beam-free", "opencode/comet-free"];
    const f = await open(createOpenCodeDriver(async () => ({ default: free[0]!, options: free.map((id) => ({ id, label: id })) })), "opencodeGo", (scratch) => ({
      FAKE_ACP_MODELS: free.join(","), FAKE_ACP_EMPTY_MODELS: free.join(","), FAKE_ACP_TOOL_LIMIT: "30", FAKE_ACP_DUMP: join(scratch, "dump"),
    }));
    const { done } = await f.run("t-free-limit", { model: free[0], integrations: { custom: { big: toolsFile(f.scratch, "big", 40) } } });
    expect(done).toMatchObject({ ok: false, stopReason: "no_reply" });
    const asked = readFileSync(join(f.scratch, "dump.models.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(asked).toEqual(free.flatMap((id) => [id, id]));
  }, 60_000);

  it("trims down to no MCP tools, then says in plain words what to turn off", async () => {
    const f = await open(createOpenCodeDriver(async () => ({ default: "", options: [] })), "opencodeGo", (scratch) => ({
      FAKE_ACP_MODELS: "opencode/beam-free", FAKE_ACP_RPC_FAILURE_FILE: join(scratch, "failure.json"), FAKE_ACP_RPC_APPEND_FILE: join(scratch, "rpc.jsonl"),
    }));
    writeFileSync(join(f.scratch, "failure.json"), JSON.stringify({
      code: -32603, message: "Internal error: Invalid value for 'tools': maximum number of items is 128.", data: { service: "session", errorName: "APIError" },
    }));
    const { done, events } = await f.run("t-limit-twice", { model: "opencode/beam-free" });
    expect(done).toMatchObject({ ok: false });
    // untrimmed, then 104, 52, 26, 13, 6 and no MCP tools at all
    expect(prompts(f.scratch)).toEqual(Array.from({ length: 7 }, () => ["session/prompt", "session/prompt.error"]).flat());
    expect(events.filter((event) => event.type === "runtime.error")).toEqual([expect.objectContaining({
      message: expect.stringContaining("this model takes at most 128 tools and this bot offers more, even with its tool lists trimmed"),
    })]);
  });
});
