import { isDeepStrictEqual } from "node:util";

import shipped from "./agent-desktop-tools.json" with { type: "json" };

export type DesktopTool = "desktop_observe" | "desktop_act";
export const DESKTOP_TOOLS = ["desktop_observe", "desktop_act"] as const satisfies readonly DesktopTool[];
export const namesDesktopTool = (title: unknown): boolean => typeof title === "string" && DESKTOP_TOOLS.some((tool) => title.includes(tool));

export const DESKTOP_COMMANDS: Record<DesktopTool, readonly string[]> = {
  desktop_observe: [
    "snapshot", "find", "screenshot", "get", "is", "wait", "list-windows", "list-apps", "list-displays", "list-surfaces",
    "list-notifications", "clipboard-get", "status", "skills get",
  ],
  desktop_act: [
    "click", "double-click", "triple-click", "right-click", "type", "set-value", "clear", "focus", "select", "toggle", "check",
    "uncheck", "expand", "collapse", "scroll", "scroll-to", "press", "hover", "drag", "mouse-move", "mouse-click", "mouse-wheel",
    "launch", "close-app", "focus-window", "resize-window", "move-window", "minimize", "maximize", "restore", "open-system-surface",
    "dismiss-notification", "dismiss-all-notifications", "notification-action", "clipboard-set", "clipboard-clear",
  ],
};

const GUIDE = `{command: "skills get", name: "desktop"} is the guide, name: "platform" is about this system.`;
const DESCRIPTIONS: Record<DesktopTool, string> = {
  desktop_observe: `Reads apps on the computer. ${GUIDE} The guide's flags are arguments here: --window-id is window_id.`,
  desktop_act: `Operates apps on the computer, in the background unless headed is true. A place in a window's screenshot is its window_xy. Its guide: desktop_observe ${GUIDE}`,
};
const HEADED = { type: "boolean", description: "Use the real mouse and keyboard and let the window come to the front, for this call." };
const SAVES_A_FILE = ["output_path", "out"];

type Schema = Record<string, unknown>;

interface ProgramTool {
  name: string;
  description: string;
  inputSchema: { properties: Record<string, Schema>; required?: string[] };
}

export interface ProgramCall {
  name: string;
  arguments: Record<string, unknown>;
  headed: boolean;
}

export const programTool = (command: string) => `desktop_${command.trim().replace(/[ -]/g, "_")}`;
const offers = (tool: DesktopTool, name: string) => DESKTOP_COMMANDS[tool].some((command) => programTool(command) === name);
const flagsAsArguments = (text: string) =>
  text.replaceAll("--headed", "headed: true").replace(/--([a-z][a-z-]*)/g, (_, flag: string) => flag.replaceAll("-", "_"));
const readable = (schema: Schema): Schema =>
  typeof schema.description === "string" ? { ...schema, description: flagsAsArguments(schema.description) } : schema;
const inCommon = (one: Schema, other: Schema): Schema =>
  Object.fromEntries(Object.entries(one).filter(([key, value]) => isDeepStrictEqual(value, other[key])));

const RELEASED = shipped.tools as unknown as readonly ProgramTool[];
function definitions(commands: Record<DesktopTool, readonly string[]>) {
  return DESKTOP_TOOLS.map((tool) => {
    const properties: Record<string, Schema> = {};
    const offered: string[] = [];
    const lines: string[] = [];
    for (const command of commands[tool]) {
      const program = RELEASED.find((one) => one.name === programTool(command));
      if (!program) continue;
      const taken = Object.entries(program.inputSchema.properties).filter(([name]) => !SAVES_A_FILE.includes(name));
      for (const [name, schema] of taken) properties[name] = properties[name] ? inCommon(properties[name], readable(schema)) : readable(schema);
      const names = taken.map(([name]) => (program.inputSchema.required?.includes(name) ? `${name}*` : name));
      offered.push(command);
      lines.push(`${command}(${names.join(", ")}): ${program.description.replace(/^agent-desktop [^:]+: /, "")}`);
    }
    const command = { type: "string", enum: offered, description: `Each command with its arguments, * = required:\n${flagsAsArguments(lines.join("\n"))}` };
    const shown: Record<string, Schema> = { command, ...(tool === "desktop_act" ? { headed: HEADED } : {}), ...properties };
    return {
      name: tool,
      description: DESCRIPTIONS[tool],
      inputSchema: { type: "object", properties: shown, required: ["command"], additionalProperties: false },
      annotations: { readOnlyHint: tool === "desktop_observe" },
    };
  });
}

/** What a bot is told of its two tools: agent-desktop 1.4.1 itself lists one tool per command. */
export const DESKTOP_TOOL_DEFINITIONS = definitions(DESKTOP_COMMANDS);
const BESIDE_CONTROL: Record<DesktopTool, string> = { desktop_observe: "for what the answers of control do not show", desktop_act: "for what control has no step for" };
export const DESKTOP_TOOLS_BESIDE_CONTROL = definitions({
  desktop_observe: ["snapshot", "screenshot", "wait", "list-windows", "list-apps", "list-displays", "list-surfaces", "list-notifications", "clipboard-get", "status", "skills get"],
  desktop_act: [
    "double-click", "triple-click", "right-click", "type", "expand", "collapse", "scroll", "scroll-to", "press", "hover", "drag", "mouse-move", "mouse-click", "mouse-wheel", "launch", "close-app", "focus-window", "resize-window", "move-window", "minimize", "maximize", "restore",
    "open-system-surface", "dismiss-notification", "dismiss-all-notifications", "notification-action", "clipboard-set", "clipboard-clear",
  ],
}).map((tool) => ({ ...tool, description: `Only ${BESIDE_CONTROL[tool.name]}. ${tool.description}` }));

/** Security: an allow list. Everything else the program can do (batch, sessions, sandboxes, traces, saving to a file while
 * only observing) is refused here. */
export function programCall(tool: DesktopTool, { command, headed, ...args }: Record<string, unknown>): ProgramCall | { refused: string } {
  if (typeof command !== "string") return { refused: `${tool} needs a command.` };
  const name = programTool(command);
  if (!offers(tool, name)) {
    const other = DESKTOP_TOOLS.find((one) => offers(one, name));
    return { refused: other ? `${command} is a command of ${other}.` : `${tool} has no command "${command}". Its commands: ${DESKTOP_COMMANDS[tool].join(", ")}.` };
  }
  const saves = SAVES_A_FILE.find((argument) => args[argument] !== undefined);
  if (saves) return { refused: `${command} can't save a file here: leave out ${saves}.` };
  return { name, arguments: args, headed: tool === "desktop_act" && headed === true };
}
