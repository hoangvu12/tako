import { z } from "zod";

import type { Refusal } from "./contract.ts";

const SHORT_CHARS = 200;

export const shortText = z.string().trim().max(SHORT_CHARS);
export const noArguments = z.object({}).strict();

const isLeftOut = (value: unknown) => value === null || value === undefined || (typeof value === "string" && !value.trim());

export function fieldsOf(args: unknown): Record<string, unknown> | undefined {
  if (isLeftOut(args)) return {};
  let sent = args;
  if (typeof args === "string") {
    try { sent = JSON.parse(args); }
    catch { return undefined; }
  }
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) return undefined;
  return Object.fromEntries(Object.entries(sent).map(([name, value]) => [name, isLeftOut(value) ? undefined : value]));
}

export function readArguments<Schema extends z.ZodType>(schema: Schema, args: unknown): { given: z.infer<Schema> } | Refusal {
  const read = schema.safeParse(fieldsOf(args));
  if (read.success) return { given: read.data };
  const [issue] = read.error.issues;
  const names = issue?.code === "unrecognized_keys" ? issue.keys.map((key) => key.slice(0, 40)).slice(0, 3).join(", ") : issue?.path.join(".");
  return { refused: `Nothing was looked up: ${names ? `${names} is missing, too long or not something this function takes` : "the arguments could not be read"}. Call it again with the arguments it describes.` };
}
