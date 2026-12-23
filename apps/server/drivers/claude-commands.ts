import { randomUUID } from "node:crypto";
import { open, readdir, realpath, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

import { OUTPUT_READ_CHARS, type Printed } from "../command-text.ts";
import type { EngineCommand, EngineCommands } from "./engine-commands.ts";

const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);
const SAFE_ID = /^[\w-]+$/;
/** Claude Code 2.1.354 sends a foreground command's `task_started` about this long after the command began. */
const ANNOUNCED_LATE_MS = 3_000;

interface ShellCall { command: string; description?: string; at: number }
interface Running { toolUseId: string; background: boolean; command: EngineCommand }

/** Where Claude Code keeps its tasks' output: `<folder>/<project>/<session>/tasks/<task>.output`. */
export function claudeTasksFolder(env: Record<string, string | undefined>): string {
  const windows = process.platform === "win32";
  return join(env.CLAUDE_CODE_TMPDIR || (windows ? tmpdir() : "/tmp"), windows ? "claude" : `claude-${process.getuid!()}`);
}

// Security: a bot can write in this folder, so only a regular file that really is inside it is read.
async function readEnd(folder: string, path: string): Promise<Printed | null> {
  try {
    const real = await realpath(path);
    if (!real.startsWith(`${await realpath(folder)}${sep}`) || !(await stat(real)).isFile()) return null;
    const file = await open(real, "r");
    try {
      const { size } = await file.stat();
      const length = Math.min(size, OUTPUT_READ_CHARS);
      const { bytesRead, buffer } = await file.read(Buffer.alloc(length), 0, length, size - length);
      return { text: buffer.toString("utf8", 0, bytesRead), startCut: size > length };
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}

function outputReader(folder: string, session: string, task: string): () => Promise<Printed | null> {
  const inProject = join(session, "tasks", `${task}.output`);
  let found: string | undefined;
  return async () => {
    if (!SAFE_ID.test(session) || !SAFE_ID.test(task)) return null;
    if (found) return readEnd(folder, found);
    for (const project of await readdir(folder).catch(() => [])) {
      const path = join(folder, project, inProject), printed = await readEnd(folder, path);
      if (!printed) continue;
      found = path;
      return printed;
    }
    return null;
  };
}

const resultText = (content: unknown): string =>
  typeof content === "string" ? content
    : Array.isArray(content) ? content.map((block) => (typeof block?.text === "string" ? block.text : "")).join("") : "";

export function claudeCommands(engine: EngineCommands, options: { threadId: string; folder: string; control(frame: unknown): Promise<boolean> }) {
  const calls = new Map<string, ShellCall>();
  const tasks = new Map<string, Running>();

  const started = (o: any) => {
    const call = calls.get(o.tool_use_id);
    if (o.task_type !== "local_bash" || !call || typeof o.task_id !== "string") return;
    tasks.set(o.task_id, {
      toolUseId: o.tool_use_id, background: o.is_backgrounded === true,
      command: engine.start({
        threadId: options.threadId, command: call.command, description: call.description,
        startedAt: Math.max(call.at, Date.now() - ANNOUNCED_LATE_MS),
        stop: () => options.control({ type: "control_request", request_id: randomUUID(), request: { subtype: "stop_task", task_id: o.task_id } }),
        readOutputFile: outputReader(options.folder, String(o.session_id), o.task_id),
      }),
    });
  };
  const forget = (taskId: string, task: Running) => {
    tasks.delete(taskId);
    calls.delete(task.toolUseId);
  };
  const ended = (taskId: string, state: "done" | "failed" | "stopped") => {
    const task = tasks.get(taskId);
    task?.command.end(state);
    if (task?.background) forget(taskId, task);
  };
  const answered = (block: any) => {
    const [taskId, task] = [...tasks].find(([, one]) => one.toolUseId === block.tool_use_id) ?? [];
    if (!taskId || !task) return void calls.delete(block.tool_use_id);
    if (task.background) return;
    task.command.replaceIfLonger(resultText(block.content));
    task.command.end(block.is_error ? "failed" : "done");
    forget(taskId, task);
  };

  return {
    frame(o: any): void {
      if (o?.type === "system") {
        if (o.subtype === "task_started") started(o);
        else if (o.subtype === "task_updated" && o.patch?.is_backgrounded === true) {
          const task = tasks.get(o.task_id);
          if (task) task.background = true;
        } else if (o.subtype === "task_notification") {
          ended(o.task_id, o.status === "completed" ? "done" : o.status === "stopped" || o.status === "killed" ? "stopped" : "failed");
        }
        return;
      }
      if (o?.type !== "assistant" && o?.type !== "user") return;
      for (const block of Array.isArray(o.message?.content) ? o.message.content : []) {
        if (block.type === "tool_result") answered(block);
        else if (block.type === "tool_use" && SHELL_TOOLS.has(block.name) && typeof block.input?.command === "string") {
          calls.set(block.id, { command: block.input.command, description: typeof block.input.description === "string" ? block.input.description : undefined, at: Date.now() });
        }
      }
    },
    processExited(): void {
      for (const { command } of tasks.values()) command.end("stopped");
      tasks.clear();
    },
  };
}
