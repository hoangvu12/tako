import readline from "node:readline";

import { agentsMcp } from "./agents-mcp.ts";
import type { Json } from "./agents-client.ts";

const handle = agentsMcp(process.env);
const send = (msg: Json) => process.stdout.write(JSON.stringify(msg) + "\n");

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on("line", (line) => {
  const t = line.trim();
  if (!t) return;
  let msg: Json;
  try {
    msg = JSON.parse(t) as Json;
  } catch {
    return;
  }
  void handle(msg).then((reply) => { if (reply) send(reply); }, (e) => {
    if (msg.id !== undefined) send({ jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: (e as Error).message } } as Json);
  });
});
rl.on("close", () => process.exit(0));
