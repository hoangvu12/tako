import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";

export async function startCodexAppServer({ args = [], env, clientInfo, onSpawn, onStderr }) {
  const child = spawn(process.env.PROBE_CODEX ?? "codex", ["app-server", ...args], { env: { PATH: process.env.PATH, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  onSpawn(child);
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
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill("SIGTERM");
    await once(child, "exit");
  };
  try {
    await rpc("initialize", { clientInfo });
  } catch (error) {
    await stop();
    throw error;
  }
  send({ method: "initialized" });
  return {
    rpc,
    takeNextEvent(method) {
      const at = seen.findIndex((message) => message.method === method);
      return at === -1 ? new Promise((resolve) => { waiters.push({ method, resolve }); }) : Promise.resolve(seen.splice(at, 1)[0]);
    },
    stop,
  };
}
