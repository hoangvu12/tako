import { redactSecretsInText } from "../../redact.ts";
import { fieldsOf } from "./arguments.ts";
import type { CallTool, CalledChat, LookUpAsked } from "./contract.ts";
import type { ListedTool, ReadingDoor } from "./doors.ts";
import { clipEnd } from "./text.ts";

export const ANSWER_CHARS = 4_000;
export const LONGEST_LOOK_MS = 8_000;
const TOOL_CHARS = 200;
const FIELD_CHARS = 90;

const NOT_A_LOOK_UP = "Nothing was done: that is no look-up. Whatever does, changes, starts or sends something goes to delegate.";
const CUT = "\n(The rest was left out. Ask for less to see it.)";

const FIELDS_THAT_DO_MORE: Readonly<Record<string, readonly string[]>> = {
  assignment_status: ["wait_ms"],
  list_documents: ["export_as"],
  trigger_info: ["include_address"],
  EMAIL_READ_MESSAGE: ["save_attachments"],
};

interface Schema {
  type?: string | readonly string[];
  description?: string;
  enum?: readonly unknown[];
  items?: Schema;
  properties?: Readonly<Record<string, Schema>>;
  required?: readonly string[];
}

function beforeFields(sentence: string, fields: readonly string[]): string {
  const at = Math.min(...fields.map((field) => sentence.indexOf(field)).filter((index) => index >= 0));
  if (at === Infinity) return sentence;
  const whole = sentence.slice(0, at).replace(/[,;:(][^,;:(]*$/, "");
  return whole.length < at ? `${whole.trim()}.` : "";
}

function inWholeSentences(text: string, max: number, leftOut: readonly string[] = []): string {
  const [first = "", ...rest] = text.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+/).map((sentence) => beforeFields(sentence, leftOut)).filter(Boolean);
  let kept = clipEnd(first, max);
  for (const sentence of rest) {
    if (kept.length + sentence.length + 1 > max) break;
    kept = `${kept} ${sentence}`;
  }
  return kept;
}

const typeOf = ({ type }: Schema): string | undefined => typeof type === "string" ? type : type?.find((one) => one !== "null");

function shortSchema(schema: Schema): Schema {
  const type = typeOf(schema), description = schema.description && inWholeSentences(schema.description, FIELD_CHARS);
  if (type === "object" && !schema.properties) return { type: "string", description: `${description ?? ""} Written as JSON.`.trim() };
  return {
    ...(type ? { type } : {}),
    ...(description ? { description } : {}),
    ...(schema.enum ? { enum: schema.enum } : {}),
    ...(schema.items ? { items: shortSchema(schema.items) } : {}),
    ...(schema.properties ? { properties: Object.fromEntries(Object.entries(schema.properties).map(([name, field]) => [name, shortSchema(field)])) } : {}),
    ...(schema.required?.length ? { required: schema.required } : {}),
  };
}

const withoutActingFields = (tool: string, fields: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(Object.entries(fields).filter(([name]) => !FIELDS_THAT_DO_MORE[tool]?.includes(name)));

function shortTool({ name, description, inputSchema }: ListedTool): CallTool {
  const { properties = {}, required = [] } = inputSchema as Schema;
  const { properties: fields = {} } = shortSchema({ type: "object", properties: withoutActingFields(name, properties) as Record<string, Schema> });
  return {
    name, description: inWholeSentences(description, TOOL_CHARS, FIELDS_THAT_DO_MORE[name]),
    parameters: { type: "object", properties: fields, ...(required.length ? { required } : {}) },
  };
}

export interface BotReads<Call extends CalledChat> {
  tools(call: CalledChat): readonly CallTool[];
  answer(asked: LookUpAsked, call: Call): Promise<string>;
}

async function within<Answer>(look: (signal: AbortSignal) => Promise<Answer>): Promise<Answer> {
  const late = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const why = new Error("the look-up took too long");
      late.abort(why);
      reject(why);
    }, LONGEST_LOOK_MS);
  });
  try { return await Promise.race([look(late.signal), tooLate]); }
  finally { clearTimeout(timer); }
}

export function createBotReads<Call extends CalledChat>(doorsOf: (call: CalledChat) => readonly ReadingDoor<Call>[]): BotReads<Call> {
  return {
    tools: (call) => doorsOf(call).flatMap(({ tools }) => tools.map(shortTool)),
    async answer({ name, args }, call) {
      const door = doorsOf(call).find(({ tools }) => tools.some((tool) => tool.name === name));
      if (!door) return NOT_A_LOOK_UP;
      const fields = fieldsOf(args);
      if (!fields) return "Nothing was looked up: the input could not be read. Call it again with a JSON object of its fields.";
      const text = redactSecretsInText(await within((signal) => door.call(name, withoutActingFields(name, fields), { call, signal }))).trim();
      return text.length > ANSWER_CHARS ? `${clipEnd(text, ANSWER_CHARS - CUT.length)}${CUT}` : text || "Nothing was found.";
    },
  };
}
