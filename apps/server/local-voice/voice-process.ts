import { fork, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { resolveProxy } from "../proxy-paths.ts";

export type VoiceRequest =
  | { op: "warm"; halves: { hear: boolean; speak: boolean } }
  | { op: "speak"; text: string; voice: string; speed: number }
  | { op: "transcribe"; samples: Float32Array; words: readonly string[] };

type Reply = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string };

export interface VoiceProcess {
  neverCrashedOnThisVersion(): boolean;
  warm(halves: { hear: boolean; speak: boolean }): Promise<void>;
  speak(text: string, voice: string, speed: number, signal?: AbortSignal): Promise<Float32Array>;
  transcribe(samples: Float32Array, words?: readonly string[]): Promise<string>;
  /** Resolves once the process is gone: Windows keeps the files it loaded locked until then. */
  stop(): Promise<void>;
}

const DEFAULT_VOICE_IDLE_MS = 3 * 60_000;

const CRASH_SIGNALS = new Set(["SIGSEGV", "SIGBUS", "SIGILL", "SIGABRT", "SIGFPE", "SIGTRAP"]);
const ABORT_EXIT_CODE = 134;
const FIRST_WINDOWS_ERROR_STATUS = 0xc0000000;
const WINDOWS_CTRL_C_EXIT = 0xc000013a;

function isNativeCrash(code: number | null, signal: NodeJS.Signals | null): boolean {
  if (signal) return CRASH_SIGNALS.has(signal);
  return code === ABORT_EXIT_CODE || (code !== null && code >= FIRST_WINDOWS_ERROR_STATUS && code !== WINDOWS_CTRL_C_EXIT);
}

/** ONNX Runtime 1.31.1 has taken down the whole harness on Windows and Linux while loading the voice's models, so it
 * runs in a child of its own; a crash there ends only the voice. */
export function createVoiceProcess({ modelDir, entry = resolveProxy("local-voice/voice-worker"), version = process.env.TAKO_APP_VERSION || "dev", givesWay = false, hearsWith = "moonshine", log = () => {} }: {
  modelDir: string;
  entry?: string;
  version?: string;
  givesWay?: boolean;
  /** Peel brings an ONNX Runtime of its own, and Windows reuses an already loaded library of the same name. */
  hearsWith?: "moonshine" | "peel";
  log?: (line: string) => void;
}): VoiceProcess {
  const configuredIdle = Number(process.env.TAKO_VOICE_IDLE_MS);
  const idleTimeoutMs = Number.isFinite(configuredIdle) && configuredIdle >= 1_000 ? configuredIdle : DEFAULT_VOICE_IDLE_MS;
  const marker = path.join(modelDir, hearsWith === "peel" ? "peel-crashed.json" : "runtime-crashed.json");
  let crashed = (() => {
    try {
      return JSON.parse(readFileSync(marker, "utf8")).version === version;
    } catch {
      return false;
    }
  })();
  type Pending = Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; isWarmingAgain: boolean }>;
  let child: { proc: ChildProcess; pending: Pending; hears: boolean } | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const stopped = new WeakSet<ChildProcess>();
  let nextId = 1;
  let endedUnanswered = false;

  const clearIdle = () => {
    if (!idleTimer) return;
    clearTimeout(idleTimer);
    idleTimer = null;
  };

  const stopChild = (): Promise<void> => {
    clearIdle();
    if (!child) return Promise.resolve();
    const { proc } = child;
    const gone = new Promise<void>((resolve) => proc.once("exit", () => resolve()));
    stopped.add(proc);
    proc.kill();
    child = null;
    return gone;
  };

  const armIdle = () => {
    clearIdle();
    if (!child || child.pending.size > 0) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (child && child.pending.size === 0) void stopChild();
    }, idleTimeoutMs);
    idleTimer.unref?.();
  };

  const start = () => {
    const pending: Pending = new Map();
    const failAll = (error: Error) => {
      for (const waiter of pending.values()) waiter.reject(error);
      pending.clear();
    };
    const proc = fork(entry, [], {
      execPath: process.execPath,
      execArgv: [],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", TAKO_VOICE_MODELS_DIR: modelDir, TAKO_VOICE_HEARS_WITH: hearsWith, ...(givesWay ? { TAKO_VOICE_GIVES_WAY: "1" } : {}) },
      serialization: "advanced",
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    proc.on("message", (reply: Reply) => {
      const waiter = pending.get(reply.id);
      if (!waiter) return;
      pending.delete(reply.id);
      endedUnanswered = false;
      if (reply.ok) waiter.resolve(reply.value);
      else waiter.reject(new Error(reply.error));
      if (child?.proc === proc && pending.size === 0) armIdle();
    });
    proc.once("error", (error) => {
      if (child?.proc === proc) child = null;
      clearIdle();
      failAll(error);
    });
    proc.once("exit", (code, signal) => {
      if (child?.proc === proc) child = null;
      clearIdle();
      if (stopped.has(proc)) return failAll(new Error("the built-in voice was stopped"));
      if (!isNativeCrash(code, signal) && !endedUnanswered) {
        endedUnanswered = true;
        log(`built-in voice process ended (code=${code} signal=${signal}); it starts again when it is next needed`);
        return failAll(new Error("the built-in voice stopped before it answered"));
      }
      crashed = true;
      log(`built-in voice process crashed (code=${code} signal=${signal}); it stays off until the app updates`);
      try {
        mkdirSync(modelDir, { recursive: true });
        writeFileSync(marker, JSON.stringify({ version, code, signal }));
      } catch {
      }
      failAll(new Error("the built-in voice cannot run on this computer"));
    });
    proc.unref();
    proc.channel?.unref();
    return { proc, pending, hears: false };
  };

  /** ONNX Runtime 1.31.1 runs synchronously, so a sentence in the making ends only with its process. */
  const startAgain = (hear: boolean) => {
    void stopChild();
    request({ op: "warm", halves: { hear, speak: true } }, { isWarmingAgain: true }).catch(() => {});
  };

  const request = <T>(message: VoiceRequest, { signal, isWarmingAgain = false }: { signal?: AbortSignal; isWarmingAgain?: boolean } = {}): Promise<T> => {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (crashed) return Promise.reject(new Error("the built-in voice cannot run on this computer"));
    clearIdle();
    const { proc, pending } = (child ??= start());
    if (message.op === "transcribe" || message.op === "warm" && message.halves.hear) child.hears = true;
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
      const giveUp = () => {
        if (!pending.delete(id)) return;
        reject(signal!.reason);
        if (child?.pending === pending && [...pending.values()].every((waiter) => waiter.isWarmingAgain)) startAgain(child.hears);
      };
      signal?.addEventListener("abort", giveUp, { once: true });
      const settled = <V>(settle: (value: V) => void) => (value: V) => {
        signal?.removeEventListener("abort", giveUp);
        settle(value);
      };
      pending.set(id, { resolve: settled(resolve as (value: unknown) => void), reject: settled(reject), isWarmingAgain });
      proc.send({ ...message, id }, (error) => {
        if (error && pending.delete(id)) {
          if (pending.size === 0) armIdle();
          reject(error);
        }
      });
    });
  };

  return {
    neverCrashedOnThisVersion: () => !crashed,
    warm: (halves) => request({ op: "warm", halves }),
    speak: (text, voice, speed, signal) => request({ op: "speak", text, voice, speed }, { signal }),
    transcribe: (samples, words = []) => request({ op: "transcribe", samples, words }),
    stop: stopChild,
  };
}
