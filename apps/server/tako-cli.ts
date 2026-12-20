import { readFileSync } from "node:fs";

import { commandName, TAKO_REFUSED_CODE, toolName } from "./drivers/tako-commands.ts";
import { bm25Ranker } from "./mcp-directory.ts";
import { OWN_MCP_HTTP_PATH } from "./routes/own-mcp-http-path.ts";

const TAKO_EXIT = { ok: 0, toolError: 1, usage: 2, refused: 3, turnEnded: 4 } as const;

type Schema = { type?: unknown; properties?: Record<string, Schema>; required?: string[]; items?: Schema; description?: unknown; enum?: unknown[] };
type Tool = { name: string; description: string; inputSchema: Schema };
type Json = Record<string, unknown>;

class Exit extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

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
    throw new Exit(TAKO_EXIT.toolError, "Takodachi could not be reached, so nothing was run.");
  }
  if (response.status === 401) throw new Exit(TAKO_EXIT.turnEnded, "this turn has ended, so its access is gone. Its next turn gets a new one.");
  const body = await response.json().catch(() => null) as { result?: Json; error?: { code?: number; message?: string } } | null;
  if (body?.error) throw new Exit(body.error.code === TAKO_REFUSED_CODE ? TAKO_EXIT.refused : TAKO_EXIT.toolError, body.error.message ?? "refused");
  if (!response.ok || !body?.result) throw new Exit(TAKO_EXIT.toolError, `Takodachi answered HTTP ${response.status}.`);
  return body.result;
}

const listTools = async (env: NodeJS.ProcessEnv): Promise<Tool[]> => (await rpc(env, "tools/list", {})).tools as Tool[];

const lead = (text: string): string => /^.*?[.!?](?=\s|$)/s.exec(text)?.[0] ?? text;

function typeOf(schema: Schema | undefined): string {
  return Array.isArray(schema?.type) ? String(schema.type.find((type) => type !== "null")) : String(schema?.type ?? "string");
}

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

function parseValue(flag: string, raw: string, schema: Schema | undefined): unknown {
  const type = typeOf(schema);
  if (type === "integer" || type === "number") {
    const value = Number(raw);
    if (!raw.trim() || !Number.isFinite(value) || (type === "integer" && !Number.isInteger(value))) throw new Exit(TAKO_EXIT.usage, `--${flag} takes a ${type}, not "${raw}".`);
    return value;
  }
  if (type === "boolean") {
    if (raw === "true" || raw === "false") return raw === "true";
    throw new Exit(TAKO_EXIT.usage, `--${flag} takes true or false, not "${raw}".`);
  }
  if (type === "object" || (type === "array" && raw.trimStart().startsWith("["))) {
    try { return JSON.parse(raw); } catch { throw new Exit(TAKO_EXIT.usage, `--${flag} takes JSON, which "${raw}" is not.`); }
  }
  return type === "array" ? [parseValue(flag, raw, schema?.items)] : raw;
}

function parseArguments(args: readonly string[], schema: Schema | undefined): { arguments: Json; json: boolean } {
  const properties = schema?.properties ?? {};
  const out: Json = {};
  let json = false;
  const bare: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const word = args[index]!;
    if (word === "--json") { json = true; continue; }
    if (!word.startsWith("--")) { bare.push(word); continue; }
    const [flag, inline] = word.slice(2).split(/=(.*)/s, 2) as [string, string | undefined];
    const negated = inline === undefined && flag.startsWith("no-") && typeOf(properties[toolName(flag.slice(3))]) === "boolean";
    const key = toolName(negated ? flag.slice(3) : flag);
    const field = properties[key];
    if (schema && !field) throw new Exit(TAKO_EXIT.usage, `no flag --${flag} here. tako help <command> lists its flags.`);
    if (negated) { out[key] = false; continue; }
    if (inline === undefined && typeOf(field) === "boolean") { out[key] = true; continue; }
    const raw = inline ?? args[++index];
    if (raw === undefined) throw new Exit(TAKO_EXIT.usage, `--${flag} needs a value.`);
    const value = parseValue(flag, raw, field);
    out[key] = Array.isArray(value) && Array.isArray(out[key]) && typeOf(field) === "array" && !raw.trimStart().startsWith("[") ? [...out[key] as unknown[], ...value] : value;
  }
  if (bare.length && schema) {
    const only = (schema?.required ?? []).filter((name) => typeOf(properties[name]) === "string");
    if (bare.length > 1 || only.length !== 1 || out[only[0]!] !== undefined) throw new Exit(TAKO_EXIT.usage, `"${bare.join(" ")}" is not a flag. tako help <command> lists its flags.`);
    out[only[0]!] = bare[0];
  }
  return { arguments: out, json };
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
