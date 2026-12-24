import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import { desktopProgramOn } from "../../apps/server/computers/virtual/virtual-screen.ts";

const page = `<!doctype html><meta charset="utf-8"><title>Isolated browser fixture</title>
<style>body{padding:40px;font:24px sans-serif}input,button{font:inherit;margin:12px;padding:12px}</style>
<h1>Isolated fixture form</h1><form action="/submitted"><label>Fixture name <input name="name" aria-label="Fixture name"></label><button>Save fixture</button></form>`;
export const httpFixture = `from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from pathlib import Path
from html import escape
import json
PAGE = ${JSON.stringify(page)}
class Handler(BaseHTTPRequestHandler):
    timeout = 5
    def do_GET(self):
        parsed = urlparse(self.path)
        cookie = None
        if parsed.path == "/cookie":
            value = parse_qs(parsed.query).get("value", [""])[0]
            cookie = "FixtureScreen=" + value + "; Path=/; SameSite=Strict; Max-Age=3600"
            content = "<!doctype html><title>Cookie set</title><h1>Cookie set " + escape(value) + "</h1>"
        elif parsed.path == "/observe":
            value = self.headers.get("Cookie", "")
            screen = parse_qs(parsed.query).get("screen", ["primary"])[0]
            if not screen.isdigit() or not 2 <= int(screen) <= 21:
                screen = "primary"
            Path("/tmp/cookie-" + screen + ".json").write_text(json.dumps({"cookie": value}))
            content = "<!doctype html><title>Cookie observed</title><h1>Cookie observed " + escape(value) + "</h1>"
        elif parsed.path == "/submitted":
            value = parse_qs(parsed.query).get("name", [""])[0]
            with Path("/tmp/submissions").open("a") as saved:
                saved.write(value + "\\n")
            content = "<!doctype html><title>Saved " + escape(value) + "</title><h1>Saved " + escape(value) + "</h1>"
        else:
            content = PAGE
        encoded = content.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        if cookie is not None:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(encoded)
    def log_message(self, *args):
        pass
server = ThreadingHTTPServer(("127.0.0.1", 8765), Handler)
server.daemon_threads = True
server.serve_forever()
`;

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function eventually(read, match, description, timeout = 15_000) {
  const deadline = performance.now() + timeout;
  let last;
  for (;;) {
    try { last = await read(); if (match(last)) return last; } catch (error) { last = error; }
    if (performance.now() >= deadline) throw new Error(`${description}: ${JSON.stringify(last)}`);
    await sleep(100);
  }
}

/** agent-desktop on one screen of a container, as a bot's tools start it. */
export async function connectDesktop(container, screen) {
  const child = spawn("docker", [...desktopProgramOn(container, screen, ["-i"]), "mcp", "--headed"], { stdio: ["pipe", "pipe", "inherit"] });
  let nextId = 0;
  const pending = new Map();
  createInterface({ input: child.stdout }).on("line", line => {
    const message = JSON.parse(line);
    pending.get(message.id)?.(message);
  });
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 25_000);
    pending.set(id, message => {
      clearTimeout(timer);
      pending.delete(id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
  await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "dusk-desktop-fixture", version: "1" } });
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  return {
    async call(command, args = {}) {
      const { content } = await rpc("tools/call", { name: `desktop_${command}`, arguments: args });
      const answer = JSON.parse(content.find(part => part.type === "text").text);
      assert.equal(answer.ok, true, `${command}: ${JSON.stringify(answer.error)}`);
      return answer.data;
    },
    async close() {
      child.stdin.end();
      if (child.exitCode === null) await Promise.race([new Promise(resolve => child.once("close", resolve)), sleep(1000)]);
      if (child.exitCode === null) child.kill("SIGTERM");
    },
  };
}

/** Types into the fixture page's form and saves it, the way a bot does. */
export async function saveFixtureForm(desktop, value) {
  const { tree } = await eventually(() => desktop.call("snapshot", { app: "chromium" }), answer => find(answer.tree, "Fixture name"), "the fixture form was not readable");
  await desktop.call("type", { ref_id: find(tree, "Fixture name"), text: value });
  await desktop.call("click", { ref_id: find(tree, "Save fixture") });
}

function find(node, name) {
  if (node.ref_id && node.name === name) return node.ref_id;
  for (const child of node.children ?? []) {
    const ref = find(child, name);
    if (ref) return ref;
  }
}
