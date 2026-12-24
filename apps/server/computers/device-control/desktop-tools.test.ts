import { describe, expect, it } from "vite-plus/test";

import shipped from "./agent-desktop-tools.json" with { type: "json" };
import { DESKTOP_COMMANDS, DESKTOP_TOOL_DEFINITIONS, DESKTOP_TOOLS, programCall } from "./desktop-tools.ts";

const RELEASED = shipped.tools as unknown as Array<{ name: string; inputSchema: { properties: object; required?: string[] } }>;
const KIMI_BYTES_PER_TOOL = 12_000;

function commandsAsDescribed(definition: (typeof DESKTOP_TOOL_DEFINITIONS)[number]) {
  return String(definition.inputSchema.properties.command!.description).split("\n").slice(1).map((line) => {
    const [, command, names] = /^([a-z -]+)\(([^)]*)\): \S/.exec(line)!;
    return { command: command!, names: names ? names.split(", ") : [] };
  });
}

describe("agent-desktop 1.4.1 as a bot's two tools", () => {
  it("describes every command with exactly the arguments the program takes and needs", () => {
    for (const definition of DESKTOP_TOOL_DEFINITIONS) {
      const described = commandsAsDescribed(definition);
      expect(described.map(({ command }) => command)).toEqual(DESKTOP_COMMANDS[definition.name]);
      expect(definition.inputSchema.properties.command!.enum).toEqual(DESKTOP_COMMANDS[definition.name]);
      for (const { command, names } of described) {
        const call = programCall(definition.name, { command });
        const program = RELEASED.find((tool) => "name" in call && tool.name === call.name)!;
        const { properties, required = [] } = program.inputSchema;
        const needed = names.filter((name) => name.endsWith("*")).map((name) => name.slice(0, -1));
        const optional = names.filter((name) => !name.endsWith("*"));
        expect(needed.toSorted(), command).toEqual(required.toSorted());
        expect([...needed, ...optional].toSorted(), command).toEqual(Object.keys(properties).filter((name) => name !== "output_path" && name !== "out").toSorted());
        expect(Object.keys(definition.inputSchema.properties), command).toEqual(expect.arrayContaining([...needed, ...optional]));
      }
    }
  });

  it("offers no command that keeps state for the program, runs several at once or reaches past the desktop", () => {
    const offered = DESKTOP_TOOL_DEFINITIONS.flatMap((definition) => definition.inputSchema.properties.command!.enum as string[]);
    expect(offered.filter((command) => /batch|session|sandbox|trace|overlay|permissions/.test(command))).toEqual([]);
  });

  it("fits the smallest limit a provider has for one tool", () => {
    for (const definition of DESKTOP_TOOL_DEFINITIONS) expect(Buffer.byteLength(JSON.stringify(definition.inputSchema)), definition.name).toBeLessThan(KIMI_BYTES_PER_TOOL);
  });
});

describe("a bot's call as the program's own", () => {
  it("names the program's tool and passes the other arguments on", () => {
    expect(programCall("desktop_act", { command: "set-value", ref_id: "@s1:e4", value: "Đà Nẵng" }))
      .toEqual({ name: "desktop_set_value", arguments: { ref_id: "@s1:e4", value: "Đà Nẵng" }, headed: false });
    expect(programCall("desktop_observe", { command: "skills get", name: "desktop" }))
      .toEqual({ name: "desktop_skills_get", arguments: { name: "desktop" }, headed: false });
  });

  it("asks for the real mouse only when an action says so", () => {
    expect(programCall("desktop_act", { command: "drag", from_xy: "1,2", to_xy: "3,4", headed: true }))
      .toEqual({ name: "desktop_drag", arguments: { from_xy: "1,2", to_xy: "3,4" }, headed: true });
    expect(programCall("desktop_observe", { command: "snapshot", headed: true })).toMatchObject({ headed: false });
  });

  it("refuses what the two tools don't offer", () => {
    for (const command of ["batch", "session end", "desktop_batch", "sandbox exec", "cursor-overlay disable", "trace show", "nonsense"]) {
      for (const tool of DESKTOP_TOOLS) expect(programCall(tool, { command }), command).toEqual({ refused: expect.stringContaining(`no command "${command}"`) });
    }
    expect(programCall("desktop_observe", { command: "click", ref_id: "@s1:e4" })).toEqual({ refused: "click is a command of desktop_act." });
    expect(programCall("desktop_act", {})).toEqual({ refused: "desktop_act needs a command." });
  });

  it("refuses to save a file while only observing", () => {
    expect(programCall("desktop_observe", { command: "screenshot", output_path: "C:\\Users\\a\\x.png" })).toEqual({ refused: "screenshot can't save a file here: leave out output_path." });
    expect(programCall("desktop_observe", { command: "clipboard-get", out: "x.png" })).toEqual({ refused: "clipboard-get can't save a file here: leave out out." });
  });
});
