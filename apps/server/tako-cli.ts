import { readFileSync } from "node:fs";

import { commandName, TAKO_REFUSED_CODE, toolName } from "./drivers/tako-commands.ts";
import { bm25Ranker } from "./mcp-directory.ts";
import { OWN_MCP_HTTP_PATH } from "./routes/own-mcp-http-path.ts";
import { Exit, type Json, parseArguments, type Schema, TAKO_EXIT, typeOf } from "./tako-cli-args.ts";

type Tool = { name: string; description: string; inputSchema: Schema };

const FIND_MATCHES = 5;
const GENERAL_USAGE = "usage: tako <command> [--field value ...] [--json] | tako help [command] | tako find <words>";

function connection(env: NodeJS.ProcessEnv): { url: string; token: string } {
  const url = env.DUSK_TAKO_URL ?? "";
  const file = env.DUSK_TAKO_FILE ?? "";
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url) || !file) throw new Exit(TAKO_EXIT.turnEnded, "this shell was not started by a Takodachi turn, so tako has no access here.");
  let token = "";
  try { token = readFileSync(file, "utf8").trim(); } catch {}
  if (!token) throw new Exit(TAKO_EXIT.turnEnded, "this turn's access is gone. Its next turn gets a new one.");
  return { url, token };
}

const unanswered = (method: string) => method === "tools/call"
  ? "Takodachi stopped answering mid-command, so whether it ran is unknown. Check what it would have changed before running it again."
  : "Takodachi could not be reached, so no command ran.";

async function rpc(env: NodeJS.ProcessEnv, method: string, params: Json): Promise<Json> {
  const { url, token } = connection(env);
  let response: Response;
  try {
    response = await fetch(`${url}${OWN_MCP_HTTP_PATH}cli`, {
      method: "POST", redirect: "error",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  } catch {
    throw new Exit(TAKO_EXIT.toolError, unanswered(method));
  }
  if (response.status === 401) throw new Exit(TAKO_EXIT.turnEnded, "this turn has ended, so its access is gone. Its next turn gets a new one.");
  const body = await response.json().catch(() => null) as { result?: Json; error?: { code?: number; message?: string } } | null;
  if (body?.error) throw new Exit(body.error.code === TAKO_REFUSED_CODE ? TAKO_EXIT.refused : TAKO_EXIT.toolError, body.error.message ?? "refused");
  if (!body) throw new Exit(TAKO_EXIT.toolError, unanswered(method));
  if (!response.ok || !body.result) throw new Exit(TAKO_EXIT.toolError, `Takodachi answered HTTP ${response.status}.`);
  return body.result;
}

const listTools = async (env: NodeJS.ProcessEnv): Promise<Tool[]> => (await rpc(env, "tools/list", {})).tools as Tool[];

const lead = (text: string): string => /^.*?[.!?](?=\s|$)/s.exec(text)?.[0] ?? text;

function flagLine(name: string, schema: Schema, required: boolean): string {
  const type = typeOf(schema);
  const value = type === "boolean" ? "" : Array.isArray(schema.enum) ? ` <${schema.enum.join("|")}>` : ` <${type === "array" || type === "object" ? `${type}: JSON` : type}>`;
  const about = typeof schema.description === "string" ? `  ${schema.description}` : "";
  return `  --${commandName(name)}${value}${required ? " (required)" : ""}${about}`;
}

function helpFor(tool: Tool): string {
  const properties = Object.entries(tool.inputSchema.properties ?? {});
  const required = new Set(tool.inputSchema.required ?? []);
  return [`tako ${commandName(tool.name)}: ${tool.description}`, "", properties.length ? "Flags:" : "No flags.",
    ...properties.map(([name, schema]) => flagLine(name, schema, required.has(name))), "  --json  print the result as JSON"].join("\n");
}

function index(tools: Tool[]): string {
  return ["Commands (tako help <command> for its flags):", ...tools.map((tool) => `  ${commandName(tool.name)}  ${lead(tool.description)}`),
    "", "Exit codes: 0 ok, 1 the command failed, 2 usage, 3 refused here, 4 this turn's access has ended."].join("\n");
}

function printed(result: Json, json: boolean): { text: string; isError: boolean } {
  const content = Array.isArray(result.content) ? result.content as Array<{ type?: string; text?: string }> : [];
  const text = content.filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n");
  const isError = result.isError === true;
  if (!json || isError) return { text, isError };
  return { text: JSON.stringify(result.structuredContent ?? { text }, null, 2), isError };
}

async function runTako(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const [verb, ...rest] = argv;
    if (verb === undefined || verb === "--help" || verb === "-h") return { code: TAKO_EXIT.ok, stdout: index(await listTools(env)), stderr: "" };
    if (verb === "help") {
      const tools = await listTools(env);
      if (!rest.length) return { code: TAKO_EXIT.ok, stdout: index(tools), stderr: "" };
      const tool = tools.find((one) => one.name === toolName(rest[0]!));
      if (!tool) throw new Exit(TAKO_EXIT.usage, `no command ${rest[0]} here. tako help lists them.`);
      return { code: TAKO_EXIT.ok, stdout: helpFor(tool), stderr: "" };
    }
    if (verb === "find") {
      const words = rest.join(" ").trim();
      if (!words) throw new Exit(TAKO_EXIT.usage, "usage: tako find <words for what you want to do>");
      const ranked = await bm25Ranker(words, await listTools(env), FIND_MATCHES);
      return { code: TAKO_EXIT.ok, stdout: ranked.length ? ranked.map((tool) => `${commandName(tool.name)}  ${lead(String(tool.description))}`).join("\n") : `Nothing matched "${words}". tako help lists every command.`, stderr: "" };
    }
    if (verb.startsWith("-")) throw new Exit(TAKO_EXIT.usage, GENERAL_USAGE);
    const name = toolName(verb);
    const tool = (await listTools(env)).find((one) => one.name === name);
    const call = parseArguments(rest, tool?.inputSchema);
    const { text, isError } = printed(await rpc(env, "tools/call", { name, arguments: call.arguments }), call.json);
    return isError ? { code: TAKO_EXIT.toolError, stdout: "", stderr: text } : { code: TAKO_EXIT.ok, stdout: text, stderr: "" };
  } catch (error) {
    if (error instanceof Exit) return { code: error.code, stdout: "", stderr: `tako: ${error.message}` };
    throw error;
  }
}

async function main(): Promise<void> {
  const { code, stdout, stderr } = await runTako(process.argv.slice(2), process.env);
  if (stdout) process.stdout.write(stdout.endsWith("\n") ? stdout : `${stdout}\n`);
  if (stderr) process.stderr.write(stderr.endsWith("\n") ? stderr : `${stderr}\n`);
  process.exitCode = code;
}

void main();
