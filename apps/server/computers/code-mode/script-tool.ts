import { z } from "zod";

import { runScript, SCRIPT_LIMITS, type Picture, type ScriptStep, type StepAnswer } from "./run-script.ts";

export const RUN_SCRIPT_TOOL = "run_script";
const OBSERVE = "desktop_observe";
const ACT = "desktop_act";

export interface ToolResult {
  content: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[];
  structuredContent?: unknown;
  isError?: boolean;
  /** The call was refused for a reason no other step can get past: the person stopped the bot, or didn't allow it. */
  endsScript?: true;
}
export interface OfferedTool { name: string; inputSchema: { properties?: Record<string, unknown> } }

export const RUN_SCRIPT_DEFINITION = {
  name: RUN_SCRIPT_TOOL,
  description:
    `Run JavaScript that works on this computer in many steps with one call: loops, conditions, reading many rows, waiting until something appears. ` +
    `\`await desktop(command, args)\` runs one command of ${OBSERVE} or ${ACT}, \`await browser(command, args)\` one agent_browser_ tool (browser("click", …) is agent_browser_click), each with that tool's own arguments. ` +
    `Both return the answer's data and throw when it fails. Also there: \`await sleep(ms)\` and console.log; no files, network or shell. \`return\` what you want to see. ` +
    `Screenshots taken in the script come back with its result, the last ${SCRIPT_LIMITS.pictures} of them.`,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      script: { type: "string", maxLength: SCRIPT_LIMITS.scriptChars, description: "The body of an async function." },
      timeout_ms: { type: "integer", minimum: 100, maximum: SCRIPT_LIMITS.maxMs, description: `Default ${SCRIPT_LIMITS.defaultMs}.` },
    },
    required: ["script"],
  },
} as const;

const scriptArguments = z.strictObject({
  script: z.string().min(1).max(SCRIPT_LIMITS.scriptChars),
  timeout_ms: z.number().int().min(100).max(SCRIPT_LIMITS.maxMs).default(SCRIPT_LIMITS.defaultMs),
});

export type CallTool = (name: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<ToolResult>;

export async function callRunScript(args: unknown, tools: { offered: readonly OfferedTool[]; call: CallTool }, signal: AbortSignal): Promise<ToolResult> {
  const input = scriptArguments.safeParse(args);
  if (!input.success) return { content: [{ type: "text", text: z.prettifyError(input.error) }], isError: true };
  const { ok, text, pictures } = await runScript({
    script: input.data.script, timeoutMs: input.data.timeout_ms, signal,
    runStep: async (step, stepSignal) => {
      const call = toolCallOf(step, tools.offered);
      return "error" in call ? { ok: false, error: call.error } : stepAnswer(await tools.call(call.name, call.arguments, stepSignal));
    },
  });
  if (!ok) return { content: [{ type: "text", text }], isError: true };
  return { content: [{ type: "text", text }, ...pictures.map((picture) => ({ type: "image" as const, ...picture }))] };
}

function commandsOf(tool: OfferedTool | undefined): readonly string[] {
  const command = tool?.inputSchema.properties?.command;
  return z.object({ enum: z.array(z.string()) }).safeParse(command).data?.enum ?? [];
}

function toolCallOf({ program, command, args }: ScriptStep, offered: readonly OfferedTool[]): { name: string; arguments: Record<string, unknown> } | { error: string } {
  if (program === "browser") {
    const name = `agent_browser_${command.replace(/^agent_browser_/, "").replaceAll(/[ -]/g, "_")}`;
    return offered.some((tool) => tool.name === name) ? { name, arguments: args } : { error: `there is no ${name} tool` };
  }
  const name = [OBSERVE, ACT].find((tool) => commandsOf(offered.find((one) => one.name === tool)).includes(command));
  return name ? { name, arguments: { command, arguments: args } } : { error: `neither ${OBSERVE} nor ${ACT} has this command` };
}

const answered = z.object({ data: z.unknown().optional(), error: z.unknown().optional(), response: z.object({ data: z.unknown().optional() }).optional() });

function stepAnswer(result: ToolResult): StepAnswer {
  const text = result.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");
  if (result.endsScript) return { ends: text };
  const structured = answered.safeParse(result.structuredContent).data;
  if (result.isError) {
    const failed = z.object({ code: z.string(), message: z.string() }).safeParse(structured?.error).data;
    return { ok: false, error: failed ? `${failed.code}: ${failed.message}` : text, ...(failed ? { details: structured!.error } : {}) };
  }
  const pictures = result.content.flatMap((part): Picture[] => part.type === "image" ? [{ data: part.data, mimeType: part.mimeType }] : []);
  return { ok: true, value: structured?.response?.data ?? structured?.data ?? text, ...(pictures.length ? { pictures } : {}) };
}
