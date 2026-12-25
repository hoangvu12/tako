import { describe, expect, it } from "vite-plus/test";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";

type Schema = { properties: Record<string, unknown>; required?: string[] };

function startThread(env: Record<string, string>) {
  const tool = availableTools(catalogProfileFromEnv({ TAKO_COMPUTER_SELECTION: "1", ...env })).find((one) => one.name === "start_thread");
  return tool && { description: tool.description, schema: tool.inputSchema as Schema };
}

describe("start_thread", () => {
  it("is every conversation's tool", () => {
    const tool = startThread({})!;
    expect(tool.description).toMatch(/^Open a thread of your own under this conversation/);
    expect(tool.schema.required).toEqual(["title", "message"]);
    expect(tool.schema.properties).not.toHaveProperty("device");
  });

  it("takes an optional device when other devices are known", () => {
    const tool = startThread({ TAKO_DEVICES: "1" })!;
    expect(tool.schema.properties).toHaveProperty("device");
    expect(tool.schema.required).not.toContain("device");
    expect(tool.description).toContain("With device, the thread runs on another of your devices instead");
  });
});
