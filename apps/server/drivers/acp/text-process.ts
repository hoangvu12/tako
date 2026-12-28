import { createHash } from "node:crypto";

import { killCliTree, spawnCli } from "../../procs.ts";

const MAX_LINE_CHARS = 4_000_000;
const SESSIONS_PER_PROCESS = 100;
const REFUSAL = "Tako background text allows no tools, files, terminals or approvals.";

export interface AcpTextLaunch {
  displayName: string;
  command: string;
  argv: string[];
  env: Record<string, string | undefined>;
  cwd: string;
}

export interface AcpTextCall {
  sessionId: string | null;
  update(update: any): void;
  asked(method: string): void;
  fail(error: Error): void;
}

export class AcpTextProcess {
  readonly startedAt = Date.now();
  readonly #child: ReturnType<typeof spawnCli>;
  readonly #name: string;
  readonly #whenFree: ((process: AcpTextProcess) => void) | null;
  readonly #calls = new Set<AcpTextCall>();
  readonly #pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  #nextId = 1;
  #sessions = 0;
  #retired = false;
  #initialized: Promise<any> | null = null;
  #closesSessions = false;

  constructor(launch: AcpTextLaunch, whenFree: ((process: AcpTextProcess) => void) | null = null) {
    this.#name = launch.displayName;
    this.#whenFree = whenFree;
    this.#child = spawnCli(launch.command, launch.argv, { cwd: launch.cwd, env: launch.env, stdio: ["pipe", "pipe", "pipe"], botWork: true });
    this.#child.stdout.setEncoding("utf8");
    this.#child.stderr.resume();
    this.#child.on("error", (error) => this.#lost(error));
    this.#child.on("close", (code) => this.#lost(new Error(`${this.#name} background process exited ${code ?? "on a signal"}`)));
    let buffer = "";
    this.#child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        let message: unknown;
        try {
          message = JSON.parse(line);
        } catch {
          // agents print banners and logs on stdout; only JSON lines count
          continue;
        }
        this.#receive(message);
      }
      if (buffer.length > MAX_LINE_CHARS) {
        buffer = "";
        this.#lost(new Error(`${this.#name} background output exceeded its limit`));
        void this.end();
      }
    });
  }

  get takesCalls(): boolean {
    return !this.#retired && this.#sessions < SESSIONS_PER_PROCESS;
  }

  get opened(): boolean {
    return this.#sessions > 0;
  }

  get free(): boolean {
    return this.#calls.size === 0;
  }

  join(call: AcpTextCall): void {
    this.#calls.add(call);
  }

  async leave(call: AcpTextCall, healthy: boolean): Promise<void> {
    this.#calls.delete(call);
    if (!healthy || !this.#whenFree) this.#retired = true;
    if (this.free && !this.takesCalls) {
      await this.end();
      return;
    }
    if (call.sessionId !== null) {
      if (!healthy) this.#write({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: call.sessionId } });
      this.closeSession(call.sessionId);
    }
    if (this.free) this.#whenFree?.(this);
  }

  initialize(start: () => Promise<any>): Promise<any> {
    this.#initialized ??= start().then((init) => {
      this.#closesSessions = Boolean(init?.agentCapabilities?.sessionCapabilities?.close);
      return init;
    });
    return this.#initialized;
  }

  request(method: string, params: unknown): Promise<any> {
    return new Promise((resolve, reject) => {
      if (this.#child.exitCode !== null || this.#child.signalCode !== null) return reject(new Error(`${this.#name} background call closed`));
      const id = this.#nextId++;
      this.#pending.set(id, { resolve, reject });
      this.#write({ jsonrpc: "2.0", id, method, params });
    });
  }

  openSession(cwd: string): Promise<any> {
    this.#sessions += 1;
    return this.request("session/new", { cwd, mcpServers: [] });
  }

  closeSession(sessionId: string): void {
    if (this.#closesSessions) this.request("session/close", { sessionId }).catch(() => undefined);
  }

  async end(): Promise<void> {
    this.#retired = true;
    await killCliTree(this.#child).catch(() => undefined);
  }

  #write(message: unknown): void {
    try {
      this.#child.stdin.write(`${JSON.stringify(message)}\n`);
    } catch {}
  }

  #lost(error: Error): void {
    this.#retired = true;
    for (const call of this.#calls) call.fail(error);
    for (const waiter of this.#pending.values()) waiter.reject(error);
    this.#pending.clear();
  }

  #callOf(sessionId: unknown): AcpTextCall | undefined {
    const calls = [...this.#calls];
    if (sessionId === undefined && calls.length === 1) return calls[0];
    return calls.find((call) => call.sessionId !== null && call.sessionId === sessionId);
  }

  #receive(message: any): void {
    if (message?.id !== undefined && message.method === undefined) {
      const waiter = this.#pending.get(message.id);
      this.#pending.delete(message.id);
      if (!waiter) return;
      if (message.error) waiter.reject(new Error(`${this.#name} background ${typeof message.error?.message === "string" ? message.error.message.slice(0, 200) : "request failed"}`, { cause: message.error }));
      else waiter.resolve(message.result);
      return;
    }
    if (message?.id !== undefined && typeof message.method === "string") {
      this.#write(message.method === "session/request_permission"
        ? { jsonrpc: "2.0", id: message.id, result: { outcome: { outcome: "cancelled" } } }
        : { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: REFUSAL } });
      this.#callOf(message.params?.sessionId)?.asked(message.method);
      return;
    }
    if (message?.method !== "session/update") return;
    const call = this.#callOf(message.params?.sessionId);
    if (call) call.update(message.params?.update);
    else for (const opening of this.#calls) if (opening.sessionId === null) opening.update(message.params?.update);
  }
}

export class ReadyAcpTextProcesses {
  readonly #running = new Map<AcpTextProcess, { key: string; idle?: ReturnType<typeof setTimeout> }>();
  readonly #idleMs: number;

  constructor(idleMs: number) {
    this.#idleMs = idleMs;
  }

  take(launch: AcpTextLaunch, contract: readonly (string | null | undefined)[]): AcpTextProcess {
    const key = createHash("sha256").update(JSON.stringify([launch, contract])).digest("hex");
    for (const [process, kept] of this.#running) {
      if (!process.takesCalls && process.free) void this.#end(process);
      if (kept.key !== key || !process.takesCalls) continue;
      clearTimeout(kept.idle);
      return process;
    }
    const process = new AcpTextProcess(launch, (free) => this.#keep(free, key));
    this.#running.set(process, { key });
    return process;
  }

  async endAll(): Promise<void> {
    await Promise.all([...this.#running.keys()].map((process) => this.#end(process)));
  }

  #keep(process: AcpTextProcess, key: string): void {
    const idle = setTimeout(() => void this.#end(process), this.#idleMs);
    idle.unref?.();
    this.#running.set(process, { key, idle });
  }

  #end(process: AcpTextProcess): Promise<void> {
    clearTimeout(this.#running.get(process)?.idle);
    this.#running.delete(process);
    return process.end();
  }
}
