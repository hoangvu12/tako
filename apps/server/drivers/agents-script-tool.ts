import { SCRIPT_LIMITS } from "../computers/code-mode/run-script.ts";
import { SCRIPT_INPUT_SCHEMA, textOf, type ToolResult } from "../computers/code-mode/script-tool.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";
import { TAKO_SCRIPT_TOOL } from "./tako-commands.ts";

export const TAKO_SCRIPT_PATH = "/api/internal/tako-script";

export async function callTakoScript(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const result = await context.client.api(TAKO_SCRIPT_PATH, { method: "POST", body: JSON.stringify(args) }) as unknown as ToolResult;
  return { text: textOf(result), ...(result.isError ? { isError: true } : {}) };
}

export const TAKO_SCRIPT_DEFINITION = {
  name: TAKO_SCRIPT_TOOL,
  description:
    `Run JavaScript that calls Tako's tools. Worth using for many similar calls, or a chain where one result feeds the next: only what the script returns or logs comes back to you. ` +
    `\`await tako(tool, args)\` calls one tool of this server by its name with that tool's own arguments, e.g. \`await tako("list_bots", {})\`. It returns the tool's data, an object where the tool has one and its text otherwise, and throws when the call fails. ` +
    `Lookups, searches and quiet changes work in a script; sends, secrets, cards and tako_action changes stay direct calls. ` +
    `A call that is refused or needs the person's approval ends the script; what already ran stays done. ` +
    `Also there: \`await sleep(ms)\` and console.log; no files, network or shell. ` +
    `Limits: ${SCRIPT_LIMITS.steps} calls, ${SCRIPT_LIMITS.maxMs / 1000} seconds, ${SCRIPT_LIMITS.outputChars} characters of output.`,
  inputSchema: SCRIPT_INPUT_SCHEMA,
};
