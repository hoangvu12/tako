import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vite-plus/test";

import { addThreadMcpServer, withThreadMcp } from "./thread-picks.ts";

describe("MCP servers turned on for one thread", () => {
  it("reach that thread's turns and no other thread's, and the bot's own list stays as it was", () => {
    const bot = { id: `bot-${randomUUID()}`, mcpServers: ["notes"] };
    addThreadMcpServer(bot.id, "coding", "github");
    addThreadMcpServer(bot.id, "coding", "github");
    expect(withThreadMcp(bot, "coding").mcpServers).toEqual(["notes", "github"]);
    expect(withThreadMcp(bot, "main").mcpServers).toEqual(["notes"]);
    expect(bot.mcpServers).toEqual(["notes"]);
  });

  it("turn on there one of the person's AI apps' servers that is off for the bot", () => {
    const bot = { id: `bot-${randomUUID()}`, mcpServersOff: ["github", "files"] };
    addThreadMcpServer(bot.id, "coding", "github");
    expect(withThreadMcp(bot, "coding")).toEqual({ ...bot, mcpServersOff: ["files"] });
    expect(withThreadMcp(bot, "main").mcpServersOff).toEqual(["github", "files"]);
  });
});
