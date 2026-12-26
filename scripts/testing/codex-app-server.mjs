import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import { waitForExit } from "../../apps/server/testing/cleanup.ts";

/** An initialized `codex app-server` (PROBE_CODEX, else the installed one). */
export async function startCodexAppServer({ args = [], env, onStderr }) {
  const child = spawn(process.env.PROBE_CODEX ?? "codex", ["app-server", ...args], { env: { PATH: process.env.PATH, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  const pending = new Map();
  const seen = [];
  const waiters = [];
  let next = 0;
  child.stderr.on("data", onStderr);
  createInterface({ input: child.stdout }).on("line", (line) => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const call = pending.get(message.id);
    if (!call) {
      const waiting = waiters.findIndex((waiter) => waiter.method === message.method);
      if (waiting === -1) seen.push(message); else waiters.splice(waiting, 1)[0].resolve(message);
      return;
    }
    pending.delete(message.id);
    if (message.error) call.reject(new Error(JSON.stringify(message.error))); else call.resolve(message.result);
  });
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = ++next;
    pending.set(id, { resolve, reject });
    send({ id, method, params });
  });
  await rpc("initialize", { clientInfo: { name: "tako", title: "Tako", version: "fixture" } });
  send({ method: "initialized" });
  return {
    rpc,
    /** The next notification of this kind that nobody has taken yet. */
    event(method) {
      const at = seen.findIndex((message) => message.method === method);
      return at === -1 ? new Promise((resolve) => { waiters.push({ method, resolve }); }) : Promise.resolve(seen.splice(at, 1)[0]);
    },
    stop: () => waitForExit(child, { signal: "SIGTERM" }),
  };
}
