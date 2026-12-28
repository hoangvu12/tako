import { describe, expect, it } from "vite-plus/test";

import { mcpServersForBot, mcpServersOfBot } from "./mcp-servers";

describe("mcpServersForBot", () => {
  const all = [
    { name: "notes", enabled: true },
    { name: "linear", enabled: true },
    { name: "off", enabled: false },
  ];

  it("gives a bot without a list every enabled server", () => {
    expect(mcpServersForBot(all, undefined, "b1").map((s) => s.name)).toEqual(["notes", "linear"]);
    expect(mcpServersForBot(all, null, "b1").map((s) => s.name)).toEqual(["notes", "linear"]);
  });

  it("narrows to the bot's own names and never revives a disabled server", () => {
    expect(mcpServersForBot(all, ["linear", "off", "gone"], "b1").map((s) => s.name)).toEqual(["linear"]);
    expect(mcpServersForBot(all, [], "b1")).toEqual([]);
  });

  it("never gives a bot another bot's own server", () => {
    const owned = [...all, { name: "blender", enabled: true, bot: "ingo" }];
    expect(mcpServersForBot(owned, undefined, "ingo").map((s) => s.name)).toEqual(["notes", "linear", "blender"]);
    expect(mcpServersForBot(owned, ["blender"], "pepe")).toEqual([]);
    expect(mcpServersOfBot(owned, "pepe").map((s) => s.name)).toEqual(["notes", "linear", "off"]);
  });
});
