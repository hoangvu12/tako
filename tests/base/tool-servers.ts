import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export type ToolServer = { url: string; headers: Record<string, string> } | { command: string; args: string[]; env: Record<string, string> };
export interface ToolResult { isError?: boolean; content: { text: string }[] }

interface Answer<Result> { id?: number; result?: Result; error?: { message: string } }

const START = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "pretend", version: "1" } };

const resultOf = <Result>({ result, error }: Answer<Result>): Result => {
  if (error || !result) throw new Error(`a tool server of Tako refused: ${error?.message}`);
  return result;
};

async function asks<Result>(server: ToolServer, method: string, params: Record<string, unknown>, signal: AbortSignal): Promise<Result> {
  if ("url" in server) {
    const response = await fetch(server.url, {
      method: "POST",
      signal,
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...server.headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return resultOf(await response.json() as Answer<Result>);
  }
  const program = spawn(server.command, server.args, { env: { ...process.env, ...server.env }, stdio: ["pipe", "pipe", "ignore"], signal });
  program.on("error", () => {});
  const says = (message: Record<string, unknown>) => program.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  try {
    says({ id: 0, method: "initialize", params: START });
    says({ method: "notifications/initialized" });
    says({ id: 1, method, params });
    for await (const line of createInterface({ input: program.stdout })) {
      const answer = JSON.parse(line) as Answer<Result>;
      if (answer.id === 1) return resultOf(answer);
    }
    throw new Error("a tool server of Tako ended without an answer");
  } finally {
    program.kill();
  }
}

export async function findsTool(servers: readonly ToolServer[], tool: string, signal: AbortSignal): Promise<ToolServer | undefined> {
  for (const server of servers) {
    const { tools } = await asks<{ tools: { name: string }[] }>(server, "tools/list", {}, signal);
    if (tools.some(({ name }) => name === tool)) return server;
  }
  return undefined;
}

export async function usesTool(server: ToolServer, tool: string, input: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult> {
  return await asks<ToolResult>(server, "tools/call", { name: tool, arguments: input }, signal);
}
