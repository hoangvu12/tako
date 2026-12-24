// Writes the tools of a released agent-desktop that bots get, for apps/server/computers/device-control/desktop-tools.ts.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { DESKTOP_COMMANDS, programTool } from "../apps/server/computers/device-control/desktop-tools.ts";

const binary = process.argv[2];
if (!binary) throw new Error("usage: node scripts/agent-desktop-tools.mjs <path to agent-desktop>");
const frames = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "agent-desktop-tools", version: "1" } } },
  { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
];
const { stdout, error } = spawnSync(binary, ["mcp"], { input: frames.map((frame) => `${JSON.stringify(frame)}\n`).join(""), encoding: "utf8", maxBuffer: 10_000_000 });
if (error) throw error;
const [started, listed] = stdout.trim().split("\n").map((line) => JSON.parse(line).result);
const offered = new Set(Object.values(DESKTOP_COMMANDS).flat().map(programTool));
const tools = listed.tools.filter((tool) => offered.has(tool.name))
  .map(({ name, description, inputSchema: { properties, required } }) => ({ name, description, inputSchema: { properties, ...(required ? { required } : {}) } }));
writeFileSync(fileURLToPath(new URL("../apps/server/computers/device-control/agent-desktop-tools.json", import.meta.url)),
  `{"version":${JSON.stringify(started.serverInfo.version)},"tools":[\n${tools.map((tool) => JSON.stringify(tool)).join(",\n")}\n]}\n`);
