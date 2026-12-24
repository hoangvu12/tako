import { describe, expect, it } from "vite-plus/test";

import { CATALOG_TOOL_NAMES, bridgedCallName } from "./agents-bridge-names.ts";
import { FIND_TOOL, USE_TOOL } from "./drivers/agents-bridge.ts";
import { toolDetailPreview } from "./tool-summary.ts";

describe("the catalog's names", () => {
  it("are every tool a turn could be given, whoever may call it, and neither of the bridge's own", () => {
    for (const tool of ["coordinate_bots", "list_triggers", "vm_exec", "create_bot", "skill_manage", "send_voice_note", "create_options_card"]) {
      expect(CATALOG_TOOL_NAMES.has(tool), tool).toBe(true);
    }
    expect(CATALOG_TOOL_NAMES.has(FIND_TOOL)).toBe(false);
    expect(CATALOG_TOOL_NAMES.has(USE_TOOL)).toBe(false);
    expect(CATALOG_TOOL_NAMES.size).toBeGreaterThan(30);
  });
});

describe("bridgedCallName", () => {
  const call = { name: "list_triggers", arguments: {} };

  it("reads a use_tool call as the catalog tool it names, in the engine's own spelling", () => {
    expect(bridgedCallName("mcp__agents__use_tool", call)).toBe("mcp__agents__list_triggers");
    expect(bridgedCallName("agents_use_tool", toolDetailPreview(call))).toBe("agents_list_triggers");
    expect(bridgedCallName("use_tool", call)).toBe("list_triggers");
    expect(bridgedCallName("mcp__agents__use_tool", { name: "made_up" })).toBe("mcp__agents__use_tool");
    expect(bridgedCallName("mcp__agents__find_tool", { query: "list_triggers" })).toBe("mcp__agents__find_tool");
  });
});
