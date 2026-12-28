import { SCRIPT_LIMITS } from "../computers/code-mode/run-script.ts";
import { scriptInputSchema, textOf, type ScriptTime, type ToolResult } from "../computers/code-mode/script-tool.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const TAKO_SCRIPT_TOOL = "run_tako_script";
export const TAKO_SCRIPT_PATH = "/api/internal/tako-script";
export const TAKO_SCRIPT_TIME: ScriptTime = { defaultMs: 120_000, maxMs: 600_000 };
export const TAKO_SCRIPT_WORDS = { titleChars: 80, steps: 5, stepChars: 60 };
const INPUT = scriptInputSchema(TAKO_SCRIPT_TIME);

export const SECRET_TOOL_NAMES: ReadonlySet<string> = new Set(["request_credential", "use_secret", "fill_login", "connect_ai_key"]);

export async function callTakoScript(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const result = await context.client.api(TAKO_SCRIPT_PATH, { method: "POST", body: JSON.stringify(args) }) as unknown as ToolResult;
  const images = result.content.flatMap((part) => part.type === "image" ? [part] : []);
  return { text: textOf(result), ...(images.length ? { images } : {}), ...(result.isError ? { isError: true } : {}) };
}

export const TAKO_SCRIPT_DEFINITION = {
  name: TAKO_SCRIPT_TOOL,
  description:
    `Run JavaScript that calls Tako's tools: for many similar calls, or a chain where one result feeds the next. Only what the script returns or logs comes back, and its last ${SCRIPT_LIMITS.pictures} pictures. ` +
    `\`await tako(tool, args)\` calls one tool of this server, or of your apps, email, browser or computer, e.g. \`await tako("list_bots", {})\`. It returns the tool's data, or its text, and throws when the call fails. ` +
    `Calls have the permissions of direct ones. One that needs a yes (changing or deleting something, an email, a message) returns \`{ queued: true }\`: those go on one card when the script finishes; none run if it fails. ` +
    `One whose answer the script needs (a command on a computer, a new chat, a sign-in, an app change that isn't a delete) waits for its card instead, and one yes covers repeats. A no ends the script; what ran stays done. ` +
    `Calls that don't depend on each other can go at once, with Promise.all. ` +
    `Secrets stay out: ${[...SECRET_TOOL_NAMES].join(", ")} and calls that carry a secret are direct calls. ` +
    `Also: \`await sleep(ms)\`, console.log; no files, network or shell. ` +
    `Limits: ${SCRIPT_LIMITS.steps} calls, ${TAKO_SCRIPT_TIME.maxMs / 1000} seconds without waits for cards, ${SCRIPT_LIMITS.outputChars} characters of output.`,
  inputSchema: {
    ...INPUT,
    properties: {
      title: { type: "string", maxLength: TAKO_SCRIPT_WORDS.titleChars, description: "What it does, in plain words: the person reads it on the card." },
      steps: { type: "array", maxItems: TAKO_SCRIPT_WORDS.steps, items: { type: "string", maxLength: TAKO_SCRIPT_WORDS.stepChars }, description: "Its steps, in plain words, for the same card." },
      ...INPUT.properties,
    },
    required: ["title", ...INPUT.required],
  },
};
