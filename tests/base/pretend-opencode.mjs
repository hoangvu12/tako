#!/usr/bin/env node
import { createInterface } from "node:readline";

const [what] = process.argv.slice(2);
const MODEL = "opencode/pretend-free", ANSWER = "The free AI answers.";
const configOptions = [{ id: "model", name: "Model", category: "model", type: "select", currentValue: MODEL, options: [{ value: MODEL, name: "Pretend Free" }] }];
const says = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
let agents;

const shows = (sessionId, update) => says({ method: "session/update", params: { sessionId, update } });

async function answers(sessionId) {
  if (agents?.url) {
    const words = { text: ANSWER, end_turn: true };
    shows(sessionId, { sessionUpdate: "tool_call", toolCallId: "answer", title: "agents_send_message", status: "in_progress", rawInput: words });
    const sent = await fetch(agents.url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...Object.fromEntries(agents.headers.map(({ name, value }) => [name, value])) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "send_message", arguments: words } }),
    });
    const { result, error } = await sent.json();
    if (error || result.isError) throw new Error(JSON.stringify(error ?? result));
    shows(sessionId, { sessionUpdate: "tool_call_update", toolCallId: "answer", status: "completed", content: [] });
  } else shows(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: ANSWER } });
  return { stopReason: "end_turn" };
}

const knows = {
  initialize: async () => ({ protocolVersion: 1, agentCapabilities: { mcpCapabilities: { http: true } }, authMethods: [] }),
  "session/new": async ({ mcpServers }) => {
    agents = mcpServers.find(({ name }) => name === "agents");
    return { sessionId: `pretend-${process.pid}`, configOptions };
  },
  "session/set_config_option": async () => ({ configOptions }),
  "session/close": async () => ({}),
  "session/prompt": async ({ sessionId }) => answers(sessionId),
};

if (what === "--version") console.log("9.0.0");
else if (what === "models") console.log(`${MODEL}\n${JSON.stringify({ name: "Pretend Free", cost: { input: 0, output: 0 } })}`);
else for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined || !method) continue;
  if (knows[method]) await knows[method](params).then((result) => says({ id, result }), ({ message }) => says({ id, error: { code: -32603, message } }));
  else says({ id, error: { code: -32601, message: `the pretend free AI does not know ${method}` } });
}
