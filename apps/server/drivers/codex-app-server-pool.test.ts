import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const killed: unknown[] = [];
vi.mock("../procs.ts", () => ({
  killCliTree: async (child: FakeChild) => {
    killed.push(child);
    child.die();
    return true;
  },
}));

const { CODEX_IDLE_MS, CodexAppServerPool, codexIdleMs, codexSpawnKey } = await import("./codex-app-server-pool.ts");

let nextPid = 1000;

class FakeChild extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly pid = nextPid++;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  readonly written: any[] = [];

  constructor() {
    super();
    this.stdin.setEncoding("utf8");
    this.stdin.on("data", (chunk: string) => {
      for (const line of chunk.split("\n")) if (line.trim()) this.written.push(JSON.parse(line));
    });
  }

  say(message: unknown): void {
    this.stdout.write(`${JSON.stringify(message)}\n`);
  }

  die(): void {
    if (this.exitCode !== null) return;
    this.exitCode = 0;
    this.emit("exit", 0, null);
    this.emit("close", 0, null);
  }
}

const spawn = () => new FakeChild();
const asChild = (child: FakeChild) => child as unknown as ChildProcessWithoutNullStreams;
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("Codex app-server pool", () => {
  let clock = 0;
  let pool: InstanceType<typeof CodexAppServerPool>;

  beforeEach(() => {
    killed.length = 0;
    clock = 1_000_000;
    pool = new CodexAppServerPool({ label: "test", now: () => clock, idleMs: () => CODEX_IDLE_MS, compacted: () => {} });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hands an idle app-server to the next turn with the same launch, and to no other", () => {
    const child = spawn();
    const server = pool.adopt("key-a", asChild(child));
    expect(pool.take("key-a", null)).toBeNull();
    pool.release(server);
    expect(pool.take("key-b", null)).toBeNull();
    expect(pool.take("key-a", null)).toBe(server);
    expect(server.leased).toBe(true);
  });

  it("prefers the app-server that has the thread loaded", () => {
    const a = pool.adopt("key", asChild(spawn()));
    const b = pool.adopt("key", asChild(spawn()));
    b.threads.set("native-1", { duskThreadId: "t", contract: "c", approval: {}, lastUsed: clock });
    pool.release(a);
    pool.release(b);
    expect(pool.take("key", "native-1")).toBe(b);
  });

  it("closes another idle app-server that still has the thread loaded, so no turn runs on its older copy", async () => {
    const holder = pool.adopt("old-settings", asChild(spawn()));
    holder.threads.set("native-1", { duskThreadId: "t", contract: "c", approval: {}, lastUsed: clock });
    pool.release(holder);
    expect(pool.take("new-settings", "native-1")).toBeNull();
    await flush();
    expect(killed).toEqual([holder.child]);
    expect(pool.size()).toBe(0);
  });

  it("retires a busy app-server holding the thread once its turn ends", () => {
    const busy = pool.adopt("key", asChild(spawn()));
    busy.threads.set("native-1", { duskThreadId: "t", contract: "c", approval: {}, lastUsed: clock });
    pool.take("other", "native-1");
    expect(busy.retiring).toBe(true);
    pool.release(busy);
    expect(killed).toEqual([busy.child]);
  });

  it("a busy app-server holding the thread is asked to let it go, and a new process resumes it only once it did", async () => {
    const child = spawn();
    const busy = pool.adopt("key", asChild(child));
    busy.threads.set("native-1", { duskThreadId: "t", contract: "c", approval: {}, lastUsed: clock });
    expect(pool.take("other", "native-1")).toBeNull();
    let released = false;
    void pool.released("native-1").then(() => { released = true; });
    await flush();
    expect(child.written).toEqual([{ jsonrpc: "2.0", id: 1, method: "thread/unsubscribe", params: { threadId: "native-1" } }]);
    expect(released).toBe(false);
    child.say({ jsonrpc: "2.0", id: 1, result: { status: "unsubscribed" } });
    await flush();
    expect(released).toBe(true);
    expect(killed).toEqual([]);
    await pool.released("native-1");
  });

  it("a stalled app-server that does not let the thread go in time is stopped, so the next turn can write the conversation", async () => {
    vi.useFakeTimers();
    const busy = pool.adopt("key", asChild(spawn()));
    busy.threads.set("native-1", { duskThreadId: "t", contract: "c", approval: {}, lastUsed: clock });
    pool.take("other", "native-1");
    let released = false;
    void pool.released("native-1").then(() => { released = true; });
    await vi.advanceTimersByTimeAsync(4_000);
    expect(released).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(killed).toEqual([busy.child]);
    expect(released).toBe(true);
    expect(pool.size()).toBe(0);
  });

  it("an idle app-server holding the thread has exited before the thread is resumed elsewhere", async () => {
    const holder = pool.adopt("old", asChild(spawn()));
    holder.threads.set("native-1", { duskThreadId: "t", contract: "c", approval: {}, lastUsed: clock });
    pool.release(holder);
    pool.take("new", "native-1");
    await pool.released("native-1");
    expect(killed).toEqual([holder.child]);
  });

  it("closes an idle app-server after the idle limit", async () => {
    vi.useFakeTimers();
    const server = pool.adopt("key", asChild(spawn()));
    pool.release(server);
    await vi.advanceTimersByTimeAsync(CODEX_IDLE_MS - 1_000);
    expect(killed).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(killed).toEqual([server.child]);
    expect(pool.size()).toBe(0);
  });

  it("unloads threads idle past the limit from an app-server other threads keep busy", async () => {
    const child = spawn();
    const server = pool.adopt("key", asChild(child));
    server.threads.set("stale", { duskThreadId: "t", contract: "c", approval: {}, lastUsed: clock - CODEX_IDLE_MS - 1 });
    server.threads.set("fresh", { duskThreadId: "t", contract: "c", approval: {}, lastUsed: clock });
    pool.release(server);
    await flush();
    expect(child.written).toEqual([{ jsonrpc: "2.0", id: 1, method: "thread/unsubscribe", params: { threadId: "stale" } }]);
    expect([...server.threads.keys()]).toEqual(["fresh"]);
    child.say({ jsonrpc: "2.0", id: 1, result: { status: "unsubscribed" } });
    await flush();
    expect(server.retiring).toBe(false);
  });

  it("refuses a server request that arrives while no turn holds the app-server", async () => {
    const child = spawn();
    pool.release(pool.adopt("key", asChild(child)));
    child.say({ jsonrpc: "2.0", id: 7, method: "item/commandExecution/requestApproval", params: {} });
    await flush();
    expect(child.written).toEqual([{ jsonrpc: "2.0", id: 7, error: { code: -32603, message: "No Takodachi turn is running on this thread." } }]);
  });

  it("drops an app-server that exits while idle", () => {
    const child = spawn();
    pool.release(pool.adopt("key", asChild(child)));
    child.die();
    expect(pool.size()).toBe(0);
    expect(pool.take("key", null)).toBeNull();
  });

  it("closes every idle app-server and retires the busy ones", async () => {
    const idle = pool.adopt("key", asChild(spawn()));
    const busy = pool.adopt("key", asChild(spawn()));
    pool.release(idle);
    expect(await pool.closeIdle()).toBe(true);
    expect(killed).toEqual([idle.child]);
    expect(busy.retiring).toBe(true);
  });

  it("delivers each message to the turn holding the app-server, whole lines only", async () => {
    const child = spawn();
    const server = pool.adopt("key", asChild(child));
    const seen: unknown[] = [];
    server.attach({ message: (message) => seen.push(message), stderr: () => {}, exit: () => {}, close: () => {}, error: () => {} });
    child.stdout.write('{"method":"a"}\n{"meth');
    child.stdout.write('od":"b"}\n');
    await flush();
    expect(seen).toEqual([{ method: "a" }, { method: "b" }]);
  });
});

describe("Codex warm launch key and idle time", () => {
  it("changes with anything the app-server was launched with", () => {
    const base = { cli: "codex", args: ["app-server"], env: { HOME: "/h", A: "1" }, cwd: "/w", login: null, boxedScratch: null };
    expect(codexSpawnKey(base)).toBe(codexSpawnKey({ ...base, env: { A: "1", HOME: "/h", UNSET: undefined } }));
    for (const changed of [{ args: ["app-server", "-c", "x=1"] }, { env: { HOME: "/h", A: "2" } }, { cwd: "/other" }, { login: "signed-in-again" }, { boxedScratch: "/tmp/takodachi-scratch/x/bot-a/thread-2" }]) {
      expect(codexSpawnKey({ ...base, ...changed })).not.toBe(codexSpawnKey(base));
    }
  });

  it("keeps an idle app-server five minutes unless the person configured another time", () => {
    expect(codexIdleMs({})).toBeLessThanOrEqual(CODEX_IDLE_MS);
    expect(codexIdleMs({ DUSK_CODEX_SESSION_IDLE_MS: "900000" })).toBe(900_000);
  });
});
