import { sinceCleared } from "../../../../packages/shared/chat-commands.ts";
import type { WireTask } from "../../../../packages/shared/wire.ts";
import { unwrappedCommand } from "../../drivers/codex-commands.ts";
import type { Message } from "../../store.ts";
import type { CallInProgress, LookUpReaders } from "./contract.ts";
import { oneLine } from "./text.ts";

const RECENT_MS = 7 * 86_400_000;
const CHATS_READ = 20;

export type Tool = NonNullable<Message["tool"]>;

export interface Step {
  thread: WireTask;
  at: number;
  tool: Tool;
}

export type Fields = Readonly<Record<string, unknown>>;

const SHELLS: ReadonlySet<string> = new Set(["bash", "powershell", "shell", "terminal", "run_command", "execute", "exec_command", "local_shell", "computer_exec", "vm_exec"]);
const EDITORS: ReadonlySet<string> = new Set(["edit", "multiedit", "write", "notebookedit", "str_replace", "str_replace_editor", "apply_patch", "create_file", "write_file", "edit_file", "computer_write", "write_to_file", "replace_file_content", "multi_replace_file_content"]);

const bareName = (name: string): string => name.replace(/^mcp__.+?__(?=.)/, "").toLowerCase();

export const isCommand = (tool: Tool): boolean =>
  tool.step ? tool.step.activity === "command" : tool.summary !== undefined || SHELLS.has(bareName(tool.name));

export const isFileEdit = (tool: Tool): boolean =>
  tool.step ? tool.step.activity === "edit" || tool.step.activity === "write" : EDITORS.has(bareName(tool.name));

export const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

export function parsed(text: string | undefined): unknown {
  if (!text || !/^\s*[[{]/.test(text)) return undefined;
  try { return JSON.parse(text); }
  catch { return undefined; }
}

export function textField(fields: unknown, ...names: readonly string[]): string | undefined {
  if (!isObject(fields)) return undefined;
  return names.map((name) => fields[name]).find((value): value is string => typeof value === "string" && value !== "");
}

export function commandOf({ tool }: Pick<Step, "tool">): string {
  const fields = parsed(tool.input), words = isObject(fields) ? fields.command : undefined;
  const whole = Array.isArray(words) ? words.filter((word) => typeof word === "string").join(" ") : textField(fields, "command");
  return oneLine(unwrappedCommand(whole ?? tool.summary ?? tool.step?.detail ?? tool.name));
}

export const pathOf = (thread: Pick<WireTask, "threadId">, readers: LookUpReaders): readonly Message[] => sinceCleared(readers.path(thread.threadId));

export const activeAt = (thread: WireTask): number => thread.updatedAt ?? thread.createdAt;

export const isRecent = (at: number, readers: LookUpReaders): boolean => readers.now() - at <= RECENT_MS;

export function recentThreads(call: CallInProgress, readers: LookUpReaders): WireTask[] {
  return readers.visibleThreads(call).filter((thread) => thread.busy || isRecent(activeAt(thread), readers))
    .sort((a, b) => Number(b.busy ?? false) - Number(a.busy ?? false) || activeAt(b) - activeAt(a)).slice(0, CHATS_READ);
}

export const stepsOf = (thread: WireTask, readers: LookUpReaders): Step[] =>
  pathOf(thread, readers).flatMap(({ kind, tool, at }) => kind === "activity" && tool?.itemId ? [{ thread, at, tool }] : []);
