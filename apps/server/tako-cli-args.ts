import { toolName } from "./drivers/tako-commands.ts";

export const TAKO_EXIT = { ok: 0, toolError: 1, usage: 2, refused: 3, turnEnded: 4 } as const;

export type Schema = { type?: unknown; properties?: Record<string, Schema>; required?: string[]; items?: Schema; description?: unknown; enum?: unknown[] };
export type Json = Record<string, unknown>;

export class Exit extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export function typeOf(schema: Schema | undefined): string {
  return Array.isArray(schema?.type) ? String(schema.type.find((type) => type !== "null")) : String(schema?.type ?? "string");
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

export function parseArguments(args: readonly string[], schema: Schema | undefined): { arguments: Json; json: boolean } {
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
