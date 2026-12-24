import { z } from "zod";

import { recordsText } from "../records-block.ts";
import type { ToolResult } from "./code-mode/script-tool.ts";

interface Element { role: string; ref_id?: string; name?: string; value?: string; states?: string[]; children?: Element[] }

const element: z.ZodType<Element> = z.looseObject({
  role: z.string(),
  ref_id: z.string().optional(),
  name: z.string().optional(),
  value: z.string().optional(),
  states: z.array(z.string()).optional(),
  children: z.lazy(() => z.array(element)).optional(),
});
const windowRead = z.object({ command: z.literal("snapshot"), data: z.looseObject({ snapshot_id: z.string(), tree: element }) });

const CLEAR_FROM_THE_ROLE = new Set(["available_actions", "role_description", "native_id"]);

function linesOf({ role, ref_id, name, value, states, children = [], ...rest }: Element, refsOf: string, depth = 0): string[] {
  const words = [
    ref_id?.replace(refsOf, ""),
    role,
    name && JSON.stringify(name),
    value !== undefined && `= ${JSON.stringify(value)}`,
    states?.length && `[${states.join(", ")}]`,
    ...Object.entries(rest).filter(([key]) => !CLEAR_FROM_THE_ROLE.has(key)).map(([key, more]) => `${key}: ${JSON.stringify(more)}`),
  ];
  return [`${"  ".repeat(depth)}${words.filter(Boolean).join(" ")}`, ...children.flatMap((child) => linesOf(child, refsOf, depth + 1))];
}

function read(text: string) {
  try { return windowRead.safeParse(JSON.parse(text)).data?.data; } catch { return undefined; }
}

/** What a bot reads of a window: a line per element, about a quarter of agent-desktop's JSON. */
function windowInLines(answer: ToolResult): ToolResult {
  const [first, ...others] = answer.content;
  const window = first?.type === "text" ? read(first.text) : undefined;
  if (!window) return answer;
  const { tree, snapshot_id, ...about } = window;
  const refsOf = `@${snapshot_id}:`;
  const text = [JSON.stringify(about), `The ref_id of e1 is "${refsOf}e1", and so on.`, ...linesOf(tree, refsOf)].join("\n");
  return { ...answer, content: [{ type: "text", text }, ...others] };
}

/** Security invariant: what a window shows reaches a bot as data. agent-desktop answers in JSON, a sentence of our own doesn't. */
export function windowRecords(answer: ToolResult): ToolResult {
  const { content, ...more } = windowInLines(answer);
  return { ...more, content: content.map((part) => part.type === "text" && part.text.startsWith("{")
    ? { type: "text", text: recordsText("the apps on this computer", part.text, Infinity) } : part) };
}
