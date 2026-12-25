#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

type Args = Record<string, unknown>;
type Request = { id?: number; method: string; params?: { name?: string; arguments?: Args; requestId?: number } };

const folder = join(homedir(), ".agent-desktop");
const headed = process.argv.includes("--headed");
const computer = process.argv.slice(2, process.argv.indexOf("mcp"));
const lasting = new Map<number, string>();
mkdirSync(folder, { recursive: true });

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";
const DATA: Record<string, (args: Args) => unknown> = {
  desktop_session_start: ({ name }) => ({ session_id: openSession(name) }),
  desktop_list_windows: () => [{ id: "w-1", app: "fixture", title: computer.join(" "), is_focused: true, bounds: { x: 0, y: 0, width: 15, height: 8 } }],
  desktop_screenshot: () => ({ format: "png", width: 1, height: 1, scale_factor: 1 }),
  desktop_find: ({ name }) => ({ match: { ref_id: "@s1:e1", role: "button", name } }),
  desktop_get: ({ property }) => ({ property, value: property === "bounds" ? { x: 100, y: 200, width: 40, height: 20 } : null }),
};

const undelivered = { code: "ACTION_FAILED", message: "The pointer target is unproven", details: { kind: "hit_test_unproven" }, disposition: { delivery: "not_delivered", retry: "safe" } };
const uncertain = { code: "TIMEOUT", message: "The press got no answer", disposition: { delivery: "delivery_uncertain", retry: "unsafe" } };
const refusals = ({ ref_id }: Args) => ref_id === "@page:e1" && headed ? undelivered : ref_id === "@page:e2" ? (headed ? undelivered : uncertain) : null;

const note = (asked: object) => appendFileSync(join(folder, "asked.jsonl"), `${JSON.stringify(asked)}\n`);
const answer = (id: number, result: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
const picture = (tool: string) => tool === "desktop_screenshot" ? [{ type: "image", data: PIXEL, mimeType: "image/png" }] : [];
const done = (id: number, tool: string, data: unknown) => answer(id, { content: [...picture(tool), { type: "text", text: JSON.stringify({ ok: true, data }) }], isError: false });

function openSession(name: unknown): string {
  const session = randomUUID();
  mkdirSync(join(folder, "sessions", session), { recursive: true });
  writeFileSync(join(folder, "sessions", session, "session.json"), JSON.stringify({ name }));
  mkdirSync(join(folder, "sessions", session, "snapshots", "app"), { recursive: true });
  writeFileSync(join(folder, "sessions", session, "snapshots", "app", "refmap.json"), JSON.stringify({ inner: { "@e1": { pid: 4242, role: "button" } }, counter: 1 }));
  return session;
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params = {} } = JSON.parse(line) as Request;
  if (method === "initialize") return answer(id!, { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "agent-desktop", version: "1.4.1" } });
  if (method === "notifications/cancelled") return note({ cancelled: lasting.get(params.requestId!) });
  if (method !== "tools/call") return;
  const tool = params.name!;
  note({ tool, arguments: params.arguments, ...(headed ? { headed } : {}), ...(computer.length ? { computer } : {}) });
  if (tool === "desktop_wait") return void lasting.set(id!, tool);
  const error = refusals(params.arguments!);
  if (error) return answer(id!, { content: [{ type: "text", text: JSON.stringify({ ok: false, error }) }], isError: true });
  done(id!, tool, DATA[tool]?.(params.arguments!) ?? {});
});
