import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { waitForExit } from "./cleanup.ts";

export type RpcRequest = { method: string; params?: unknown };
export type RpcAnswer = { id: number; result?: { tools?: unknown[]; content?: Array<{ text: string }>; isError?: boolean }; error?: { code: number; message: string } };
export type WireTool = { name: string; description: string; inputSchema: Record<string, unknown> };

export async function proxyLines(entry: string, env: Record<string, string>, requests: RpcRequest[]): Promise<string[]> {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("TAKO_")));
  const child = spawn(process.execPath, [entry], {
    env: { ...inherited, NODE_COMPILE_CACHE: join(homedir(), "compiled"), TAKO_HARNESS_URL: "http://127.0.0.1:9", TAKO_BOT_ID: "bot-golden", TAKO_THREAD_ID: "thread-golden", TAKO_COMMS_TOKEN: "unused", ...env },
    stdio: ["pipe", "pipe", "inherit"],
  });
  try {
    return await new Promise<string[]>((resolve, reject) => {
      const lines = new Map<number, string>();
      let buffer = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        buffer += chunk;
        let newline;
        while ((newline = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          lines.set((JSON.parse(line) as RpcAnswer).id, line);
        }
        if (lines.size === requests.length) resolve(requests.map((_, index) => lines.get(index + 1)!));
      });
      child.on("error", reject);
      child.on("exit", (code) => reject(new Error(`agents proxy exited (${code}) before answering every request`)));
      // stdin stays open until every answer is read: on Windows a pipe write in flight dies with the proxy.
      for (const [index, request] of requests.entries()) child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: index + 1, ...request })}\n`);
    });
  } finally {
    child.stdin.end();
    await waitForExit(child);
  }
}

const RPC_PREFIX = '{"jsonrpc":"2.0","id":1,"result":';

export async function toolsListWire(entry: string, env: Record<string, string>): Promise<string> {
  const [line] = await proxyLines(entry, env, [{ method: "tools/list" }]);
  if (!line!.startsWith(RPC_PREFIX) || !line!.endsWith("}")) throw new Error(`unexpected tools/list answer: ${line!.slice(0, 200)}`);
  return line!.slice(RPC_PREFIX.length, -1);
}

export async function wireForEveryProfile(entry: string, profiles: Record<string, Record<string, string>>): Promise<Record<string, string>> {
  const wireOf = async ([name, env]: [string, Record<string, string>]) => [name, await toolsListWire(entry, env)] as const;
  const [compilesForAll, ...others] = Object.entries(profiles);
  return Object.fromEntries([await wireOf(compilesForAll!), ...await Promise.all(others.map(wireOf))]);
}

export const bytes = (text: string) => Buffer.byteLength(text, "utf8");
export const toolsOf = (wire: string) => (JSON.parse(wire) as { tools: WireTool[] }).tools;
export const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
export const writeJson = (path: string, value: unknown) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};
