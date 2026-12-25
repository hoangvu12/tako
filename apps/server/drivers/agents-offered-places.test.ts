import { describe, expect, it } from "vite-plus/test";
import { agentsServerEnv, type AgentsConversation } from "../agents-turn.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { AGENTS_MCP_ENV } from "./agents-mcp-env.ts";

const conversation: AgentsConversation = {
  threadId: "thread", bot: { id: "bot" }, teamComputer: false,
  host: { skillAuthoring: false, voiceNotes: false, x: false, research: false },
};

function picker(browser: boolean) {
  const env = agentsServerEnv({ ...conversation, host: { ...conversation.host, browser } },
    { generation: "turn", depth: 0, skillAuthoring: false }, () => "fixture-capability", "http://127.0.0.1:9");
  const { description, inputSchema } = availableTools(catalogProfileFromEnv(env)).find((tool) => tool.name === "select_computer")!;
  return { description, surface: (inputSchema as unknown as { properties: { surface: { enum: string[]; description: string } } }).properties.surface };
}

describe("select_computer's places", () => {
  it("offers the built-in browser only when the server has it on", () => {
    expect(picker(true).surface.enum).toEqual(["auto", "cloud", "browser"]);
    expect(picker(true).surface.description).toContain("browser = built-in browser");
    expect(picker(true).description).toContain("web pages alone need only the browser");
    expect(picker(false).surface.enum).toEqual(["auto", "cloud"]);
    expect(picker(false).surface.description).not.toContain("browser");
    expect(picker(false).description).not.toContain("need only the browser");
    expect(AGENTS_MCP_ENV).toContain("TAKO_BUILT_IN_BROWSER");
  });
});
