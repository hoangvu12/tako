import { open, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

import { clip } from "./conversation.ts";

export interface NamedFile {
  path: string;
  contents: string;
}

const MOST_FILES = 3;
const FILE_MAX_CHARS = 16_000;
const READ_MAX_BYTES = 64_000;
const MOST_NAMES_TRIED = 60;
const WORDS = /"([^"\n]+)"|'([^'\n]+)'|([^\s"'`;|&<>()=,]+)/g;

function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value !== null && typeof value === "object" ? Object.values(value).flatMap(stringsIn) : [];
}

const namesIn = (text: string): string[] =>
  [...text.matchAll(WORDS)].flatMap(([, double, single, bare]) => double ?? single ?? bare ?? []).filter((word) => /[./\\]/.test(word) && !word.includes("://"));

async function textOf(path: string): Promise<string | null> {
  const about = await stat(path);
  if (!about.isFile()) return null;
  const file = await open(path, "r");
  try {
    const { bytesRead, buffer } = await file.read(Buffer.alloc(READ_MAX_BYTES), 0, READ_MAX_BYTES, 0);
    const read = buffer.subarray(0, bytesRead);
    return read.includes(0) ? null : `${read.toString("utf8")}${about.size > bytesRead ? `[... ${about.size - bytesRead} bytes left out ...]` : ""}`;
  } finally {
    await file.close();
  }
}

export async function filesNamedIn(input: unknown, folder: string): Promise<NamedFile[]> {
  const names = [...new Set(stringsIn(input).flatMap((text) => [text, ...namesIn(text)]))].slice(0, MOST_NAMES_TRIED);
  const found = new Map<string, NamedFile>();
  for (const name of names) {
    if (found.size === MOST_FILES) break;
    const path = name.startsWith("~/") ? join(homedir(), name.slice(2)) : isAbsolute(name) ? name : resolve(folder, name);
    if (found.has(path)) continue;
    const contents = await textOf(path).catch(() => null);
    if (contents?.trim()) found.set(path, { path: name, contents: clip(contents, FILE_MAX_CHARS) });
  }
  return [...found.values()];
}
