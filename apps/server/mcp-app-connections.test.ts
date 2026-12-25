import { afterEach, describe, expect, it } from "vite-plus/test";

import { AppConnections, type AppClient } from "./mcp-app-connections.ts";
import { McpHttpError } from "./mcp-http.ts";

const server = (command: string) => ({ command, args: [], env: {} });
let connections: AppConnections | undefined;
afterEach(() => connections?.closeAll());

function stallingClient() {
  const waiting: Array<{ resolve(value: unknown): void; reject(error: Error): void }> = [];
  const expecting: Array<{ count: number; resolve(): void }> = [];
  const made = {
    closed: false, serverInfo: undefined, extensions: undefined,
    request: (_method: string, _params: unknown, signal: AbortSignal) => new Promise((resolve, reject) => {
      if (made.closed) reject(new Error("the server stopped"));
      waiting.push({ resolve, reject });
      for (const one of expecting) if (waiting.length >= one.count) one.resolve();
      signal.addEventListener("abort", () => reject(new Error("aborted")));
    }),
    close: async () => { made.closed = true; for (const one of waiting) one.reject(new Error("the server stopped")); },
    answerWaiting: () => { for (const one of waiting) one.resolve("done"); },
    failLast: (error: Error) => waiting.at(-1)!.reject(error),
    started: (count: number) => new Promise<void>((resolve) => { if (waiting.length >= count) resolve(); else expecting.push({ count, resolve }); }),
  };
  return made;
}

function opened(max?: number) {
  const clients = new Map<string, ReturnType<typeof stallingClient>>();
  connections = new AppConnections({ max, open: async (spec) => {
    const made = stallingClient();
    clients.set((spec as { command: string }).command, made);
    return made as unknown as AppClient;
  } });
  return { connections, clients };
}

describe("app connections shared by several panels", () => {
  it("lets a running action answerWaiting when another request on the same server times out", async () => {
    const { connections, clients } = opened();
    const action = connections.request("shop", server("shop"), "tools/call", {}, new AbortController().signal);
    const impatient = new AbortController();
    const read = connections.request("shop", server("shop"), "resources/read", {}, impatient.signal);
    await clients.get("shop")!.started(2);
    impatient.abort();
    await expect(read).rejects.toThrow("aborted");
    clients.get("shop")!.answerWaiting();
    await expect(action).resolves.toBe("done");
  });

  it("lets a running action finish when the server answers another request with HTTP 500", async () => {
    const { connections, clients } = opened();
    const action = connections.request("shop", server("shop"), "tools/call", {}, new AbortController().signal);
    const read = connections.request("shop", server("shop"), "resources/read", {}, new AbortController().signal);
    await clients.get("shop")!.started(2);
    clients.get("shop")!.failLast(new McpHttpError("status", "HTTP 500", 500));
    await expect(read).rejects.toThrow("HTTP 500");
    clients.get("shop")!.answerWaiting();
    await expect(action).resolves.toBe("done");
  });

  it("goes back to its limit once the servers that were working are done", async () => {
    const { connections, clients } = opened(1);
    const running = ["shop", "maps", "mail"].map((name) => connections.request(name, server(name), "tools/call", {}, new AbortController().signal));
    await Promise.all([...clients.values()].map((client) => client.started(1)));
    for (const client of clients.values()) client.answerWaiting();
    await expect(Promise.all(running)).resolves.toEqual(["done", "done", "done"]);
    expect([...clients.values()].filter((client) => !client.closed)).toHaveLength(1);
  });

  it("makes room for one more server without stopping one that is working", async () => {
    const { connections, clients } = opened(1);
    const action = connections.request("shop", server("shop"), "tools/call", {}, new AbortController().signal);
    await clients.get("shop")!.started(1);
    const other = connections.request("maps", server("maps"), "tools/call", {}, new AbortController().signal);
    await clients.get("maps")!.started(1);
    clients.get("shop")!.answerWaiting();
    clients.get("maps")!.answerWaiting();
    await expect(Promise.all([action, other])).resolves.toEqual(["done", "done"]);
  });
});
