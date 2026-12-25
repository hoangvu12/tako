import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { agentsCatalogProfiles } from "../testing/agents-catalog-profiles.ts";
import { bytes, proxyLines, readJson, toolsListWire, toolsOf, wireForEveryProfile, writeJson, type RpcAnswer, type RpcRequest, type WireTool } from "../testing/agents-proxy-wire.ts";
import { FIND_TOOL, USE_TOOL, createToolBridge, type BridgeTool } from "./agents-bridge.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const PROXY_SOURCE = join(HERE, "agents-proxy.ts");
const GOLDENS = join(HERE, "agents-catalog-goldens");
const UPDATE = process.env.UPDATE_AGENTS_CATALOG_GOLDENS === "1";
const BRIDGE_ON = { TAKO_AGENTS_TOOL_BRIDGE: "1" };

const PROFILES = agentsCatalogProfiles();
/** The profile that mounts the most: its bridged list is checked in whole. */
const FULL = "skills+voice+x";

const bridgedWireForEveryProfile = (entry: string) =>
  wireForEveryProfile(entry, Object.fromEntries(Object.entries(PROFILES).map(([name, env]) => [name, { ...env, ...BRIDGE_ON }])));

const proxyAnswers = async (entry: string, env: Record<string, string>, requests: RpcRequest[]) =>
  (await proxyLines(entry, env, requests)).map((line) => JSON.parse(line) as RpcAnswer);

const unbridgedWire = (name: string) => JSON.stringify({ tools: availableTools(catalogProfileFromEnv({ TAKO_BOT_ID: "bot-golden", ...PROFILES[name]! })) });

const goldenPath = join(GOLDENS, "bridged.tools-list.json");

/** A bridged conversation that needs no harness: a search, a call that is not
 * the shape of one, and a name outside a non-Chief's profile. */
const BRIDGE_REQUESTS = [
  { method: "tools/call", params: { name: FIND_TOOL, arguments: { query: "cancel a wait I set earlier" } } },
  { method: "tools/call", params: { name: USE_TOOL, arguments: { arguments: { thread_id: 7 } } } },
  { method: "tools/call", params: { name: USE_TOOL, arguments: { name: "propose_team_setup", arguments: {} } } },
];

let wires: Record<string, string> = {};

beforeAll(async () => {
  wires = await bridgedWireForEveryProfile(PROXY_SOURCE);
  if (UPDATE) writeJson(goldenPath, JSON.parse(wires[FULL]!));
}, 120_000);

describe("agents proxy tools/list golden with the tool bridge on", () => {
  it("the fullest bridged profile is byte-identical to its golden", () => {
    const golden = readJson(goldenPath);
    const wire = wires[FULL]!;
    // Structural first: a readable diff naming the tool and field that moved.
    expect(JSON.parse(wire), "a wanted change: run with UPDATE_AGENTS_CATALOG_GOLDENS=1 and review the diff").toEqual(golden);
    // Then the bytes: key order and number formatting included.
    expect(wire).toBe(JSON.stringify(golden));
  });

  it("is what the catalog and the bridge compute in-process, so another front end lists the same tools", () => {
    for (const name of Object.keys(PROFILES)) {
      const turn = catalogProfileFromEnv({ TAKO_BOT_ID: "bot-golden", ...PROFILES[name]! });
      const tools = createToolBridge(availableTools(turn) as BridgeTool[]).listed;
      expect(JSON.stringify({ tools }), name).toBe(wires[name]);
    }
  });

  it("serves the unbridged goldens unless the switch is exactly 1", async () => {
    const full = JSON.stringify(readJson(join(GOLDENS, "full.tools-list.json")));
    expect(unbridgedWire(FULL)).toBe(full);
    const served = await Promise.all(["0", "", "true", "yes", "on"].map((value) => toolsListWire(PROXY_SOURCE, { ...PROFILES[FULL]!, TAKO_AGENTS_TOOL_BRIDGE: value })));
    for (const wire of [...served, await toolsListWire(PROXY_SOURCE, PROFILES[FULL]!)]) expect(wire).toBe(full);
  }, 60_000);
});

describe("agents proxy with the tool bridge on, from the packaged bundle", () => {
  let directory = "";
  afterAll(() => {
    if (directory) rmSync(directory, { recursive: true, force: true });
  });

  it("serves the same bridged bytes and answers the bridge's own calls, with no source tree beside it", async () => {
    // The proxy runs as its own process in a packaged build, so the bridge
    // and the ranker it searches with have to be inlined into the one
    // agents-proxy.js that scripts/bundle-server.mjs's options produce.
    directory = realpathSync(mkdtempSync(join(tmpdir(), "tako-agents-proxy-bridge-bundle-")));
    await build({
      entryPoints: [PROXY_SOURCE],
      bundle: true,
      platform: "node",
      target: "node20",
      format: "esm",
      outbase: join(HERE, ".."),
      outdir: directory,
      logLevel: "silent",
    });
    const bundled = join(directory, "drivers", "agents-proxy.js");
    expect(existsSync(bundled)).toBe(true);
    const source = readFileSync(bundled, "utf8");
    expect(source).not.toMatch(/from\s+["']\.{1,2}\//);
    expect(source).not.toMatch(/import\(\s*["']\.{1,2}\//);
    expect(await bridgedWireForEveryProfile(bundled)).toEqual(wires);

    const env = { ...PROFILES["non-chief"]!, ...BRIDGE_ON };
    const fromSource = await proxyAnswers(PROXY_SOURCE, env, BRIDGE_REQUESTS);
    const [found, shapeless, outside] = await proxyAnswers(bundled, env, BRIDGE_REQUESTS);
    expect((JSON.parse(found!.result!.content![0]!.text) as { matches: WireTool[] }).matches[0]!.name).toBe("cancel_wait");
    expect(shapeless!.result!.isError).toBe(true);
    expect(shapeless!.result!.content![0]!.text).toContain('use_tool needs { "name": ');
    // a bot that is not a Chief: propose_team_setup is not one of its tools
    expect(outside!.result).toEqual({ content: [{ type: "text", text: "Unknown tool: propose_team_setup" }], isError: true });
    expect([found, shapeless, outside]).toEqual(fromSource);
  }, 120_000);
});

it("the tool bridge saves every profile more than a third of its list", () => {
  for (const [name, wire] of Object.entries(wires)) expect(bytes(wire), name).toBeLessThan(bytes(unbridgedWire(name)) * 0.62);
});
