// Pins the agents proxy's tools/list wire byte for byte, from source and from the bundle, and budgets its
// size: every engine converts this JSON for its provider, and it rides every turn. To change a tool on
// purpose, run with UPDATE_AGENTS_CATALOG_GOLDENS=1, review the golden diff, and move BUDGET_BASELINE by hand.
import { OPENER_ONLY_AGENT_TOOL_NAMES } from "../agent-tool-policy.ts";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { agentsCatalogProfiles } from "../testing/agents-catalog-profiles.ts";
import { bytes, readJson, toolsOf, wireForEveryProfile, writeJson, type WireTool } from "../testing/agents-proxy-wire.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const PROXY_SOURCE = join(HERE, "agents-proxy.ts");
const GOLDENS = join(HERE, "agents-catalog-goldens");
const UPDATE = process.env.UPDATE_AGENTS_CATALOG_GOLDENS === "1";

const PROFILES = agentsCatalogProfiles();
const CHIEF_ONLY_TOOLS = ["list_team_setup", "propose_team_setup", "propose_bot_deletion", "retry_thread"];
const CHIEF_TARGET_TOOLS = ["propose_profile", "propose_model"];
const CHIEF_PROFILE_TARGET = " A Chief of Staff may pass for_bot_id (from list_bots) for a requested change to another bot.";
const TEAMWORK_TOOLS = ["coordinate_bots", "assignment_status", "list_bots", "list_threads", "close_thread", "start_thread"];
const TAKO_TOOLS = ["list_unread_notifications", "mark_notifications_read"];
/** Tako's tools may make its list at most this much longer than the same Chief's without them. */
const TAKO_ADDS = 0.02;
const RESEARCH_TOOLS = ["web_search_many", "x_search", "research_search", "research_endpoint", "research_call"];
const FULL = "skills+voice+x";

const BUDGET_BASELINE: Record<string, number> = {
  "default": 89551,
  "voice": 90307,
  "skills": 92518,
  "skills+voice": 93274,
  "non-chief": 84176,
  "voice+non-chief": 84932,
  "skills+non-chief": 87143,
  "skills+voice+non-chief": 87899,
  "skills+voice+x": 98688,
  "skills+voice+x+team": 98688,
  "default+legacy-switches": 89551,
  "default+tako": 90202,
  "skills+voice+tako": 93925,
  "default+no-computer-pick": 87929,
  "default+opened": 66125,
};

const goldenPath = join(GOLDENS, "full.tools-list.json");

let wires: Record<string, string> = {};
const withTriggers = () => Object.fromEntries(Object.entries(wires).filter(([name]) => PROFILES[name]!.TAKO_OPENED_THREAD !== "1"));

beforeAll(async () => {
  wires = await wireForEveryProfile(PROXY_SOURCE, PROFILES);
  if (UPDATE) writeJson(goldenPath, JSON.parse(wires[FULL]!));
}, 120_000);

describe("agents proxy tools/list golden", () => {
  it("the fullest profile is byte-identical to its golden", () => {
    const golden = readJson(goldenPath);
    const wire = wires[FULL]!;
    expect(JSON.parse(wire)).toEqual(golden);
    expect(wire).toBe(JSON.stringify(golden));
  });

  it("offers the three wait tools right after the trigger tools in every chat, with or without a wait", () => {
    for (const [name, wire] of Object.entries(withTriggers())) {
      const names = toolsOf(wire).map((tool) => tool.name);
      const at = names.indexOf("delete_trigger");
      expect(at, name).toBeGreaterThan(-1);
      const waits = ["wait_until", "list_waits", "cancel_wait"];
      expect(names.slice(at + 1, at + 1 + waits.length), name).toEqual(waits);
      expect(names.filter((tool) => /wait/.test(tool) && tool !== "assignment_status"), name).toEqual(waits);
    }
  });

  it("lists for every profile the full golden's tools without the ones its switches leave out", () => {
    const names = (name: string) => toolsOf(wires[name]!).map((tool) => tool.name);
    for (const [name, env] of Object.entries(PROFILES)) {
      const leftOut = new Set([
        ...(env.TAKO_VOICE_NOTES === "1" ? [] : ["send_voice_note"]),
        ...(env.TAKO_SKILL_AUTHORING_ENABLED === "1" ? [] : ["skills_list", "skill_manage"]),
        ...(env.TAKO_RESEARCH === "1" ? [] : RESEARCH_TOOLS),
        ...(env.TAKO_CHIEF_OF_STAFF === "1" ? [] : CHIEF_ONLY_TOOLS),
        ...(env.TAKO_COMPUTER_SELECTION === "1" ? [] : ["select_computer"]),
        ...(env.TAKO_OPENED_THREAD === "1" ? OPENER_ONLY_AGENT_TOOL_NAMES : []),
      ]);
      expect(names(name), name).toEqual([...names(FULL).filter((tool) => !leftOut.has(tool)), ...(env.TAKO_DEFAULT_BOT === "1" ? TAKO_TOOLS : [])]);
    }
  });

  it("every profile is a by-name subset of the full golden, tool bytes included", () => {
    const full = new Map(toolsOf(wires[FULL]!).map((tool) => [tool.name, JSON.stringify(tool)]));
    for (const [name, profile] of Object.entries(PROFILES)) {
      for (const tool of toolsOf(wires[name]!)) {
        if (profile.TAKO_CHIEF_OF_STAFF === "0" && CHIEF_TARGET_TOOLS.includes(tool.name)) continue;
        if (profile.TAKO_DEFAULT_BOT === "1" && TAKO_TOOLS.includes(tool.name)) continue;
        expect(JSON.stringify(tool), `${name}: ${tool.name}`).toBe(full.get(tool.name));
      }
    }
  });

  it("gives every turn the one teamwork surface, with start_thread on the bot itself", () => {
    type SchemaTool = Omit<WireTool, "inputSchema"> & { inputSchema: { properties: Record<string, { enum?: string[]; description?: string }> } };
    for (const [name, wire] of Object.entries(wires)) {
      const tools = new Map((toolsOf(wire) as SchemaTool[]).map((tool) => [tool.name, tool]));
      for (const tool of TEAMWORK_TOOLS) expect(tools.has(tool), `${name}: ${tool}`).toBe(true);
      const coordinate = tools.get("coordinate_bots")!.inputSchema.properties;
      expect(Object.keys(coordinate)).toEqual(["bot_ids", "message", "title", "job", "files", "in_my_folder", "isolation", "reply", "consult", "done_when", "expecting", "context", "mode", "output_schema"]);
      expect(coordinate.reply!.enum).toEqual(["resume", "none"]);
      expect(Object.keys(tools.get("assignment_status")!.inputSchema.properties)).toEqual(["id", "wait_ms"]);
      expect(tools.get("start_thread")!.inputSchema.properties.bot_id).toBeUndefined();
    }
  });

  // Providers cache a prompt from its start, tools first: one bot's id in a schema makes every other bot rewrite the whole list.
  it("lists the same bytes for two bots of the same role", () => {
    for (const chief of [true, false]) {
      const lists = ["bot-one", "bot-two"].map((botId) => JSON.stringify(availableTools({ ...catalogProfileFromEnv({}), chief, botId })));
      expect(lists[1]).toBe(lists[0]);
      expect(lists[0]).not.toContain("bot-one");
    }
  });

  it("shows only a Chief of Staff the Chief-only tools, and for_bot_id on another bot's profile or model", () => {
    type SchemaTool = Omit<WireTool, "inputSchema"> & { inputSchema: { properties: Record<string, unknown> } };
    const nonChief = Object.keys(PROFILES).filter((name) => PROFILES[name]!.TAKO_CHIEF_OF_STAFF === "0");
    expect(nonChief).toHaveLength(4);
    for (const name of nonChief) {
      const chiefTools = toolsOf(wires[name.startsWith("non-chief") ? name.replace("non-chief", "default") : name.replace("+non-chief", "")]!) as SchemaTool[];
      const tools = new Map((toolsOf(wires[name]!) as SchemaTool[]).map((tool) => [tool.name, tool]));
      for (const chiefTool of chiefTools.filter((tool) => tools.has(tool.name))) {
        let expected: SchemaTool = chiefTool;
        if (CHIEF_TARGET_TOOLS.includes(chiefTool.name)) {
          const { for_bot_id: forBotId, ...properties } = chiefTool.inputSchema.properties;
          expect(forBotId, `${name}: ${chiefTool.name}`).toBeDefined();
          expected = { ...chiefTool, description: chiefTool.description.replace(CHIEF_PROFILE_TARGET, ""), inputSchema: { ...chiefTool.inputSchema, properties } };
        }
        expect(JSON.stringify(tools.get(chiefTool.name)), `${name}: ${chiefTool.name}`).toBe(JSON.stringify(expected));
      }
      expect(chiefTools.find((tool) => tool.name === "propose_profile")!.description).toContain(CHIEF_PROFILE_TARGET);
      expect(JSON.stringify(CHIEF_TARGET_TOOLS.map((tool) => tools.get(tool)))).not.toContain("for_bot_id");
      for (const trigger of ["trigger_info", "trigger", "delete_trigger"]) {
        expect(tools.get(trigger)!.inputSchema.properties, `${name}: ${trigger}`).toHaveProperty("for_bot_id");
      }
    }
  });

  it("offers x_search alone when only X is on", () => {
    const xOnly = availableTools(catalogProfileFromEnv({ TAKO_BOT_ID: "bot-golden", ...PROFILES[FULL]!, TAKO_RESEARCH: "0" })).map((tool) => tool.name);
    expect(xOnly).toEqual(toolsOf(wires[FULL]!).map((tool) => tool.name).filter((tool) => tool === "x_search" || !RESEARCH_TOOLS.includes(tool)));
  });

  it("is what the catalog module computes in-process, so another front end mounts the same tools", () => {
    for (const [name, profile] of Object.entries(PROFILES)) {
      const tools = availableTools(catalogProfileFromEnv({ TAKO_BOT_ID: "bot-golden", ...profile }));
      expect(JSON.stringify({ tools }), name).toBe(wires[name]);
    }
  });

  it("writes the trigger fields out once, for every action of the trigger tool", () => {
    type TriggerTool = Omit<WireTool, "inputSchema"> & { inputSchema: { properties: Record<string, unknown> } };
    const trigger = toolsOf(wires[FULL]!).find((tool) => tool.name === "trigger") as TriggerTool;
    expect(Object.keys(trigger.inputSchema.properties)).toEqual(expect.arrayContaining(["action", "trigger_id", "when", "name", "instructions", "schedule", "run_on", "timeout_minutes", "clear_timeout", "continuity", "overlap", "run_on_startup", "for_bot_id"]));
    for (const wire of Object.values(withTriggers())) expect(wire.match(/"every_minutes":/g)).toHaveLength(1);
  });

  it("uses no JSON-Schema keyword a provider conversion is known to drop or mangle", () => {
    for (const [name, wire] of Object.entries(wires)) {
      expect(wire.match(/"(\$ref|\$defs|definitions|oneOf|anyOf|allOf)":/g), name).toBeNull();
    }
  });
});

describe("agents proxy tools/list from the packaged bundle", () => {
  let directory = "";
  afterAll(() => {
    if (directory) rmSync(directory, { recursive: true, force: true });
  });

  it("serves the same bytes with no source tree beside it", async () => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "tako-agents-proxy-bundle-")));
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
    expect(readFileSync(bundled, "utf8")).not.toMatch(/from\s+["']\.{1,2}\//);
    expect(await wireForEveryProfile(bundled, PROFILES)).toEqual(wires);
  }, 120_000);
});

describe("agents proxy tools/list wire size", () => {
  it.each(Object.keys(PROFILES).filter((name) => name.endsWith("+tako")))("%s adds at most 2% to the same Chief's list", (name) => {
    const without = name.slice(0, -"+tako".length);
    const tools = toolsOf(wires[name]!).map((tool) => tool.name);
    expect(tools.slice(-TAKO_TOOLS.length)).toEqual(TAKO_TOOLS);
    expect(tools.slice(0, -TAKO_TOOLS.length)).toEqual(toolsOf(wires[without]!).map((tool) => tool.name));
    expect(bytes(wires[name]!)).toBeLessThanOrEqual(Math.floor(bytes(wires[without]!) * (1 + TAKO_ADDS)));
  });

  it.each(Object.keys(PROFILES))("%s stays within 2% of its budget baseline", (name) => {
    const baseline = BUDGET_BASELINE[name];
    expect(baseline, `${name} has no BUDGET_BASELINE entry`).toBeTypeOf("number");
    const actual = bytes(wires[name]!);
    expect(actual, `${name} grew past its budget (${baseline} + 2%). Trim the catalog, or raise BUDGET_BASELINE on purpose.`)
      .toBeLessThanOrEqual(Math.floor(baseline! * 1.02));
    expect(actual, `${name} shrank by more than 2%. Lower BUDGET_BASELINE to ${actual} so the saving cannot creep back.`)
      .toBeGreaterThanOrEqual(Math.ceil(baseline! * 0.98));
  });
});
