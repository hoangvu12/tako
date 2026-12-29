import { ago, isoSecond, lastSeen } from "../../../packages/shared/device-link.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { CatalogProfile } from "./agents-catalog-profile.ts";

const PATH = "/api/internal/remote-threads";

const ON_A_DEVICE = "of your devices, by name, to run this as a new thread there on that device's helper bot, acting as you: your instructions, a copy of your memory and the skills and MCP servers you name go with it, and its memory notes are saved to your memory here. Its result resumes you here. A refusal lists your devices.";
const DEVICE_PROPERTY = { type: "string", description: `Optional: another ${ON_A_DEVICE} This device's own name runs it here, as without device.` };
const PLAIN_PROPERTY = {
  type: "boolean",
  description: "With device: true sends only the message, without your instructions, skills, MCP servers or memory. Use it for many threads at once that need no persona.",
};
const LIST_ON_A_DEVICE = { type: "string", description: "Optional: another of your devices, by name, for its own list: what a thread started there accepts." };
const START_THREAD_ON_A_DEVICE = " With device, the thread runs on another of your devices instead, and its result resumes you the same way; a project missing there is cloned or sent first.";

type CatalogTool = { name: string; description: string; inputSchema: { properties: Record<string, unknown>; required?: readonly string[] } };

export function withDeviceOption<T extends CatalogTool>(profile: Pick<CatalogProfile, "devices">, tools: readonly T[]): T[] {
  if (profile.devices !== true) return [...tools];
  return tools.map((tool) => {
    if (tool.name === "list_engines" || tool.name === "list_models") return { ...tool, inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, device: LIST_ON_A_DEVICE } } };
    if (tool.name !== "start_thread") return tool;
    return { ...tool, description: `${tool.description}${START_THREAD_ON_A_DEVICE}`, inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, device: DEVICE_PROPERTY, plain: PLAIN_PROPERTY } } };
  });
}

export const threadExists = (thread: Record<string, unknown>) =>
  `Task ${String(thread.taskId)} already has thread #${String(thread.title)} [thread id: ${String(thread.threadId)}] (${String(thread.state)}), so nothing new started. Send more to it with message_thread.`;

export async function callRemoteThread(
  request: Record<string, unknown> & { device: string; plain: boolean },
  context: ToolCallContext,
): Promise<ToolCallResult | { here: string }> {
  const { ok, body } = await context.client.apiResponse(PATH, { method: "POST", body: JSON.stringify(request) });
  if (!ok) return { text: `Couldn't start that thread: ${String(body.error ?? "unknown reason")}`, isError: true };
  if (body.here === true) return { here: String(body.device) };
  if (body.existing === true) return { text: threadExists(body) };
  const opened = `Started thread #${String(body.title)} on ${String(body.device)} [thread id: ${String(body.threadId)}].`;
  const added = `${typeof body.taskId === "string" ? ` Task ${body.taskId}.` : ""}${Array.isArray(body.mcp) ? ` Its MCP servers: ${body.mcp.join(" ")}` : ""}${typeof body.warning === "string" ? `\n${body.warning}` : ""}${Array.isArray(body.notes) ? `\n${body.notes.join("\n")}` : ""}`;
  if (body.state === "failed") return { text: `${opened} It could not start there: ${String(body.error ?? "unknown reason")}.${added}`, isError: true };
  const timing = body.state !== "queued" ? " It is running now."
    : body.position ? ` This bot is running all the threads it may at once on that device, so this one waits in line (number ${Number(body.position)}) and starts by itself when one ends.`
    : " That device can't reach this one right now, so it starts by itself once it can.";
  return { text: `${opened}${timing} Its result wakes you here when it ends. Do not wait on it or poll it; continue other work, and end your turn when none is left.${added}` };
}

const STATE_WORDS: Record<string, string> = { running: "running", queued: "queued", "waiting-on-you": "waiting on the person", done: "done", failed: "failed", idle: "idle", closed: "closed" };

export function threadState(row: Record<string, unknown>): string {
  const state = STATE_WORDS[String(row.state)] ?? String(row.state);
  const at = (key: string) => (typeof row[key] === "number" ? row[key] : undefined);
  const knownAt = at("knownAt"), since = at("since"), last = at("lastActivityAt");
  if (knownAt !== undefined) return `last known ${state} ${lastSeen(isoSecond(knownAt), Date.now(), "as of")}${typeof row.offline === "string" ? `; ${row.offline}` : ""}`;
  return `${state}${since !== undefined ? ` since ${ago(since)}` : ""}${last !== undefined ? `, last activity ${ago(last)}` : ""}`;
}

export async function remoteThreadLines(context: ToolCallContext): Promise<string[]> {
  const { ok, body } = await context.client.apiResponse(PATH);
  if (!ok) return [`(Couldn't read the threads you started on other devices: ${String(body.error ?? "unknown reason")})`];
  if (!Array.isArray(body.threads)) return [];
  return body.threads.map((row: Record<string, unknown>) => `- #${String(row.title)} (on device ${String(row.device)}, ${threadState(row)}) [thread id: ${String(row.threadId)}]`);
}
