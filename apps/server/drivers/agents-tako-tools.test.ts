import { describe, expect, it } from "vite-plus/test";

import { availableTools, catalogProfileFromEnv, fullInputSchema } from "./agents-catalog.ts";
import { TAKO_TOOL_DEFINITIONS } from "./agents-tako-tools.ts";

const listed = (env: Record<string, string>) => availableTools(catalogProfileFromEnv({ TAKO_BOT_ID: "milo", TAKO_CHIEF_OF_STAFF: "1", ...env }));

describe("Tako's two notification tools on the wire", () => {
  const milo = listed({ TAKO_DEFAULT_BOT: "1" }).slice(-2) as Array<{ name: string; inputSchema: Record<string, any> }>;

  it("are listed last, in this order, only with TAKO_DEFAULT_BOT", () => {
    expect(milo.map((tool) => tool.name)).toEqual(["list_unread_notifications", "mark_notifications_read"]);
    for (const env of [{}, { TAKO_DEFAULT_BOT: "0" }, { TAKO_DEFAULT_BOT: "true" }] as Array<Record<string, string>>) {
      expect(listed(env).map((tool) => tool.name)).not.toEqual(expect.arrayContaining(["mark_notifications_read"]));
    }
  });

  it("keep flat, closed schemas with the required fields", () => {
    expect(milo.map((tool) => [tool.inputSchema.type, tool.inputSchema.additionalProperties, Object.keys(tool.inputSchema.properties), tool.inputSchema.required ?? []])).toEqual([
      ["object", false, [], []],
      ["object", false, ["ids"], ["ids"]],
    ]);
    expect(milo[1]!.inputSchema.properties.ids).toEqual({ type: "array", items: { type: "string" } });
    expect(fullInputSchema("mark_notifications_read")).toMatchObject({ properties: { ids: { type: "array", maxItems: 40 } } });
    expect(JSON.stringify(TAKO_TOOL_DEFINITIONS)).not.toMatch(/"(oneOf|anyOf|allOf|const|format)"/);
  });
});
