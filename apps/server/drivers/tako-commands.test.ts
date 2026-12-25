import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { takoReadCommand } from "../own-file-reads.ts";
import { loadBundledSkills } from "../skill-library.ts";
import { TAKO_CLI_BESIDE_TOOLS_PROMPT, TAKO_CLI_PROMPT } from "../system-prompt.ts";
import { parseArguments, type Schema } from "../tako-cli-args.ts";
import { agentsToolList } from "./agents-mcp.ts";
import { toolName } from "./tako-commands.ts";
import { takoActionReads } from "./tako-commands-mcp.ts";

const FULL = {
  DUSK_BOT_ID: "bot-split", DUSK_THREAD_ID: "thread-split", DUSK_HARNESS_URL: "http://127.0.0.1:9", DUSK_COMMS_TOKEN: "unused",
  DUSK_SKILL_AUTHORING_ENABLED: "1", DUSK_VOICE_NOTES: "1", DUSK_CHIEF_OF_STAFF: "1", DUSK_COMPUTER_SELECTION: "1",
  DUSK_X_RESEARCH: "1", DUSK_RESEARCH: "1",
};
const ARM_B = { ...FULL, DUSK_TAKO_CLI: "tools" };
const names = (tools: readonly { name: string }[]) => tools.map((tool) => tool.name);
const loadedUpFront = (tools: readonly { name: string; _meta?: unknown }[]) => names(tools.filter((tool) => tool._meta === undefined));

describe("the tool split", () => {
  it("keeps the sends on MCP beside the tako command, 4 of them loaded up front on Claude", () => {
    const listed = agentsToolList({ ...ARM_B, DUSK_AGENTS_DEFER: "1" }).listed;
    expect(names(listed)).toContain("chat_app_bots");
    expect(loadedUpFront(listed).sort()).toEqual(["request_credential", "send_message", "set_status", "use_secret"]);
  });

  it("splits today's tools between the tools and the command, with only tako_action on both", () => {
    const today = names(agentsToolList(FULL).available);
    const tools = names(agentsToolList(ARM_B).available);
    const commands = names(agentsToolList({ ...FULL, DUSK_TAKO_CLI: "commands" }).available);
    expect(tools.filter((name) => commands.includes(name))).toEqual(["tako_action"]);
    expect([...new Set([...tools, ...commands])].sort()).toEqual([...today].sort());
  });

  it("lists the 4 hot tools, the outbound sends and the bridge on a bridged engine", () => {
    const listed = names(agentsToolList({ ...ARM_B, DUSK_AGENTS_TOOL_BRIDGE: "1" }).listed);
    expect(listed.sort()).toEqual(["confirm_purchase", "find_tool", "request_credential", "send_message", "send_voice_note", "set_status",
      "use_secret", "use_tool"]);
  });
});

describe("tako_action as a command", () => {
  it("only looks things up", () => {
    expect(takoActionReads({ search: "rename thread" })).toBe(true);
    expect(takoActionReads({ action: "bot.list", input: {} })).toBe(true);
    expect(takoActionReads({ action: "bot.delete", input: { id: "b1" } })).toBe(false);
    expect(takoActionReads({ action: "bot.set-name", input: { id: "b1", name: "x" } })).toBe(false);
    expect(takoActionReads({ action: "pairing.list", input: {} })).toBe(false);
    expect(takoActionReads({ action: "webhook.address", input: { id: "w1" } })).toBe(false);
    expect(takoActionReads({ action: "web-panel.framing", input: { url: "https://example.com" } })).toBe(false);
    expect(takoActionReads({ action: "limits", input: { refresh: "1" } })).toBe(false);
    expect(takoActionReads({ action: "plan-usage", input: {} })).toBe(false);
    expect(takoActionReads({ action: "plan-usage", input: { refresh: "1" } })).toBe(false);
    expect(takoActionReads({ action: "bot.list", input: {}, device: "laptop" })).toBe(false);
    expect(takoActionReads({ search: "x", action: "bot.delete" })).toBe(false);
    expect(takoActionReads({ action: "no.such.action" })).toBe(false);
  });
});

describe("approving a tako command", () => {
  it("runs a plain read the way its tool runs, unasked", () => {
    for (const command of ["tako list-bots", "tako list-bots --json", "tako session-search --query 'launch plan'", "tako help trigger", "tako find who is busy"]) {
      expect(takoReadCommand(command), command).toBe(true);
    }
  });

  it("asks for a change, a tool that stays, or anything past one plain command", () => {
    for (const command of ["tako trigger --action create", "tako send-message --text hi", "tako list-bots | sh", "tako list-bots; rm -rf ~", "tako list-bots $(id)", "tako"]) {
      expect(takoReadCommand(command), command).toBe(false);
    }
  });
});

describe("the tako guide", () => {
  it("shows only command lines the parser and the catalog accept", () => {
    const tools = agentsToolList({ ...FULL, DUSK_TAKO_CLI: "commands" }).available;
    const guide = loadBundledSkills(join(import.meta.dirname, "..", "..", "..", "skills")).find((skill) => skill.manifest.id === "tako")!.instructions;
    const lines = [...`${guide}\n${TAKO_CLI_PROMPT}\n${TAKO_CLI_BESIDE_TOOLS_PROMPT}`.matchAll(/`(tako [^`]+)`/g)]
      .flatMap(([, code]) => code!.split(/\s*(?:&&|\|)\s*/))
      .filter((line) => line.startsWith("tako ") && !line.includes("<command>"));
    expect(lines.length).toBeGreaterThan(6);
    for (const line of lines) {
      const [, verb, ...rest] = line.replaceAll(/<[^>]+>/g, "x").split(/\s+/);
      if (verb === "help" || verb === "find") continue;
      const tool = tools.find((one) => one.name === toolName(verb!));
      expect(tool, line).toBeDefined();
      const schema = tool!.inputSchema as Schema;
      expect(() => parseArguments(rest, schema), line).not.toThrow();
      const parsed = parseArguments(rest, schema).arguments;
      for (const field of schema.required ?? []) expect(parsed, line).toHaveProperty(field);
    }
  });
});
