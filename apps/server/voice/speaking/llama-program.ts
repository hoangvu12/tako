import { execFile, spawn } from "node:child_process";
import { request, type IncomingMessage } from "node:http";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

import { CallRefused } from "../contract.ts";
import type { StartedProgram } from "./kept-program.ts";
import { freePort, HOME, isReachedFromOutside } from "./own-port.ts";
import { ProgramEnded, ProgramStopped, type Piped } from "./piped-program.ts";

const READY_WITHIN_MS = 60_000, ASK_AGAIN_MS = 50;
const WHOLE_SENTENCE = "2048";

/** With LLAMA_SERVER_ROUTER_PORT set, llama-server b13806 ends when its input closes and refuses requests that come from a browser. */
const settings = () => ({ LLAMA_SERVER_ROUTER_PORT: "1", ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) });

const send = (port: number, path: string, body?: string, signal?: AbortSignal) => new Promise<IncomingMessage>((resolve, reject) => {
  request({ host: HOME, port, path, method: body ? "POST" : "GET", headers: body ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {}, ...(signal ? { signal } : {}) }, resolve).once("error", reject).end(body);
});

const isHealthy = (port: number) => send(port, "/health").then((answer) => answer.resume().statusCode === 200, () => false);

async function cardOf(program: string, signal: AbortSignal): Promise<string | undefined> {
  const listing = promisify(execFile)(program, ["--list-devices"], { env: settings(), windowsHide: true, signal, timeout: READY_WITHIN_MS, killSignal: "SIGKILL" });
  const closed = new Promise((done) => listing.child.once("close", done)), { stderr } = await listing.finally(() => closed);
  return /^\s+(?:Vulkan|MTL|Metal)\d*: (.+?)(?: \(\d+ MiB.*)?$/m.exec(stderr)?.[1];
}

export function startLlama({ program, model, sound, on, log }: { program: string; model: string; sound: string; on: "gpu" | "cpu"; log(line: string): void }): StartedProgram<Piped> {
  const ending = new AbortController();
  let gone: Promise<void> = Promise.resolve(), isStopped = false;
  const ended = (how: string) => isStopped ? new ProgramStopped() : new ProgramEnded(how);

  const ready = (async () => {
    const [port, card] = await Promise.all([freePort(), on === "gpu" ? cardOf(program, ending.signal).catch((error) => { throw ended(`the graphics cards could not be listed: ${String(error)}`); }) : undefined]);
    if (isStopped) throw new ProgramStopped();
    const running = spawn(program, [
      "-m", model, "-mm", sound, "--host", HOME, "--port", String(port), "--offline", "--no-ui", "-np", "1", "-c", "4096", "-ub", WHOLE_SENTENCE, "-b", WHOLE_SENTENCE,
      ...(card ? [] : ["-dev", "none", "-mmdev", "none"]),
    ], { env: settings(), stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    running.stdin.on("error", () => {});
    ending.signal.addEventListener("abort", () => { running.kill("SIGKILL"); }, { once: true });
    let why = "";
    running.once("error", (error) => { why = String(error); });
    createInterface({ input: running.stderr }).on("line", (line) => { why = line || why; });
    gone = new Promise((resolve) => running.once("close", (code, signal) => {
      if (!ending.signal.aborted) log(`llama-server ended (${signal ?? code}): ${why}`);
      ending.abort();
      resolve();
    }));

    for (const late = Date.now() + READY_WITHIN_MS; !await isHealthy(port); await sleep(ASK_AGAIN_MS)) {
      if (ending.signal.aborted) throw ended("the program ended before it was ready");
      if (Date.now() > late) throw new ProgramEnded("the program was not ready in time");
    }
    // Security: the program asks nobody who they are, so it may answer on this computer only.
    if (await isReachedFromOutside(port)) throw new CallRefused("service", "the program can be reached from outside this computer");

    async function* ask(_kind: string, [body]: readonly string[], signal: AbortSignal): AsyncGenerator<Uint8Array, string> {
      try {
        const answer = await send(port, "/tts", body, signal);
        if (answer.statusCode !== 200) throw new CallRefused("service", `answered ${answer.statusCode}`);
        yield* answer as AsyncIterable<Uint8Array>;
        return "";
      } catch (error) {
        if (signal.aborted || error instanceof CallRefused) throw error;
        throw ended("the program stopped answering");
      }
    }
    return { readyWith: card ? ["gpu", card] : ["cpu"], ask };
  })();
  ready.catch(() => ending.abort());

  return {
    ready,
    hasEnded: () => ending.signal.aborted,
    end: async () => {
      isStopped = true;
      ending.abort();
      await ready.catch(() => {});
      await gone;
    },
  };
}
