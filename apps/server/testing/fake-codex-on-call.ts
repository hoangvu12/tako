#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { connectMcp } from "./mounted-mcp.ts";

const argv = process.argv.slice(2);
const codex = spawn(process.execPath, [fileURLToPath(new URL("./fake-codex-app-server.ts", import.meta.url)), ...argv], { stdio: ["pipe", "pipe", "inherit"] });
const setting = (key: string) => {
  const entry = argv.find((arg) => new RegExp(`^mcp_servers\\.tako_voice_call(?:_tako\\d*)?\\.${key}=`).test(arg));
  return entry ? JSON.parse(entry.slice(entry.indexOf("=") + 1)) : undefined;
};
const say = (delta: string) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { threadId: "codex-thread-1", turnId: "turn-1", itemId: "m-call", delta } })}\n`);

let started: { id: unknown; said: string } | undefined, learned = "";

const wanted = (said: string): Array<{ name: string; arguments?: object }> => {
  const file = process.env.FAKE_CODEX_CALL_USES;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  return said.includes("keep_quiet once") ? [{ name: "keep_quiet", arguments: {} }] : [];
};
async function useFunctions(said: string): Promise<void> {
  const uses = wanted(said);
  if (uses.length) {
    const server = connectMcp({ command: setting("command"), args: setting("args") });
    await server.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "codex", version: "1" } });
    for (const use of uses) {
      const result = (await server.request("tools/call", use)).result?.content?.map(({ text }) => text).join("\n") ?? "";
      if (use.name !== "keep_quiet") learned = result;
    }
    await server.close();
  }
  if (learned) say(`I know "${learned}". `);
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "turn/start") started = { id, said: JSON.stringify(params.input) };
  codex.stdin.write(`${line}\n`);
}).on("close", () => codex.stdin.end());
codex.stdin.on("error", () => {});

let relayed = Promise.resolve();
createInterface({ input: codex.stdout }).on("line", (line) => {
  const turn = started;
  const isStart = turn !== undefined && line.startsWith("{") && JSON.parse(line).id === turn.id;
  if (isStart) started = undefined;
  relayed = relayed.then(async () => {
    process.stdout.write(`${line}\n`);
    if (isStart) await useFunctions(turn.said);
  });
});
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => codex.kill(signal));
codex.on("close", (code) => void relayed.finally(() => process.exit(code ?? 1)));
