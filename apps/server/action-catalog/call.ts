import { z } from "zod";

import { ON_DEVICE_PARAM } from "../../../packages/shared/device-link.ts";
import type { RouteCall } from "../answer-as.ts";
import { doneInWords, type PlaceReader } from "../app-places.ts";
import type { Action } from "./action.ts";
import { ACTION_CATALOG } from "./index.ts";

const MAX_FOUND = 15;

export function searchActions(words: string): Action[] {
  const wanted = words.toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
  const exact = ACTION_CATALOG.find((action) => action.id === words.trim());
  if (exact) return [exact];
  const scored = ACTION_CATALOG.map((action) => {
    const text = `${action.id} ${action.title}`.toLowerCase();
    return { action, hits: wanted.filter((word) => text.includes(word)).length };
  }).filter(({ hits }) => hits > 0);
  return scored.sort((a, b) => b.hits - a.hits).slice(0, MAX_FOUND).map(({ action }) => action);
}

function choices(field: z.ZodType): readonly unknown[] | undefined {
  let inner = field;
  while (inner instanceof z.ZodOptional || inner instanceof z.ZodNullable) inner = inner.unwrap() as z.ZodType;
  return inner instanceof z.ZodEnum ? inner.options : undefined;
}

export function describeAction(action: Action, reader: PlaceReader = { language: undefined, botName: "the bot" }): string {
  const shape = action.input.shape as Record<string, z.ZodType>;
  const fields = Object.entries(shape).map(([name, field]) => {
    const options = choices(field);
    return `${name}${field.safeParse(undefined).success ? "?" : ""}${options ? ` = ${options.join("|")}` : ""}`;
  });
  const kind = action.personOnly ? `the person's to do, in ${doneInWords(action.personOnly.doneIn, reader)}` : action.risk === "approval" ? `asks the person first${action.asksFirst({}) ? "" : " when it widens access"}` : "applies at once";
  return `${action.id}: ${action.title} (${kind}; input: ${fields.join(", ") || "none"})`;
}

export function routeCall(action: Action, input: Record<string, unknown>, device?: string): RouteCall {
  const used = new Set<string>();
  const path = action.path.replace(/:(\w+)/g, (_, name: string) => {
    used.add(name);
    return encodeURIComponent(String(input[name]));
  });
  const query = new URLSearchParams();
  for (const name of action.queryFields) {
    used.add(name);
    const value = input[name];
    if (value !== undefined) query.set(name, typeof value === "string" ? value : JSON.stringify(value));
  }
  if (device) query.set(ON_DEVICE_PARAM, device);
  const search = query.size ? `?${query}` : "";
  if (action.method === "GET") return { method: "GET", path: `${path}${search}` };
  const fields = Object.fromEntries(Object.entries(input).filter(([name]) => !used.has(name)));
  const body = action.body === "base64-field"
    ? { bytes: Buffer.from(String(fields.base64), "base64"), type: String(fields.type ?? "application/octet-stream") }
    : { bytes: Buffer.from(JSON.stringify(action.body === "document-field" ? fields.document : fields)), type: "application/json" };
  return { method: action.method, path: `${path}${search}`, body };
}
