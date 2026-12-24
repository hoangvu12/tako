import assert from "node:assert/strict";

import { openDesktopSession } from "../../apps/server/computers/device-control/desktop-session.ts";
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

export function connectDesktop(container, screen) {
  const session = openDesktopSession({ command: "docker", args: desktopProgramOn(container, screen, ["-i"]), env: process.env, realMouse: "always", sessionName: "dusk-desktop-fixture", forget() {} });
  return {
    async call(command, args = {}) {
      const { content } = await session.call({ name: `desktop_${command}`, arguments: args, headed: true }, AbortSignal.timeout(25_000));
      const answer = JSON.parse(content.find(part => part.type === "text").text);
      assert.equal(answer.ok, true, `${command}: ${JSON.stringify(answer.error)}`);
      return answer.data;
    },
    close: () => session.close(),
  };
}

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
