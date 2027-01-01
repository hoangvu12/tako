#!/usr/bin/env node
import { createInterface } from "node:readline";

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  const answers = (result) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
  if (method === "initialize") answers({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "agent-desktop", version: "1.4.1" } });
  if (method === "tools/call") answers({ content: [{ type: "text", text: JSON.stringify({ ok: true, data: params.name === "desktop_session_start" ? { session_id: "one" } : {} }) }], isError: false });
});
