import { describe, expect, it } from "vite-plus/test";

import { codexSideForks, mcpCatalog } from "./codex-side-fork.ts";

function appServer(play: (forkId: string, note: (method: string, params: Record<string, unknown>) => void) => void, fork: () => unknown = () => ({ thread: { id: "fork-1" } })) {
  const sent: Array<{ method: string; params: any }> = [];
  const forks = codexSideForks(async (method, params) => {
    sent.push({ method, params });
    if (method === "thread/fork") return fork();
    if (method === "turn/start") {
      setTimeout(() => play("fork-1", (name, fields) => forks.consumesNotification({ method: name, params: { threadId: "fork-1", ...fields } })), 0);
      return { turn: { id: "fork-turn-1" } };
    }
    return {};
  }, new Set());
  return { forks, sent };
}

const ask = (forks: ReturnType<typeof codexSideForks>, signal = new AbortController().signal) => forks.ask({
  threadId: "main",
  mcpServers: { agents: { command: "node", args: ["agents.js"] }, notes: { url: "https://mcp.example.test" } },
  question: "what time is the call?",
  history: [{ question: "who wrote?", response: "Linh." }],
  signal,
});

describe("a Codex side question on a fork of the live thread", () => {
  it("forks ephemeral and read-only with every MCP server off, and answers with the fork's last message", async () => {
    const { forks, sent } = appServer((_id, note) => {
      note("item/completed", { item: { type: "agentMessage", text: "Checking." } });
      note("item/completed", { item: { type: "agentMessage", text: "8:00 AM Paris time, Friday." } });
      note("turn/completed", { turn: { id: "fork-turn-1", status: "completed" } });
    });
    expect(await ask(forks)).toBe("8:00 AM Paris time, Friday.");
    expect(sent[0]).toEqual({ method: "thread/fork", params: {
      threadId: "main", ephemeral: true, excludeTurns: true, approvalPolicy: "never", sandbox: "read-only",
      config: { mcp_servers: { agents: { command: "node", args: ["agents.js"], enabled: false }, notes: { url: "https://mcp.example.test", enabled: false } } },
    } });
    expect(sent[1]!.params.input[0].text).toBe("Earlier side question: who wrote?\nYour reply: Linh.\n\nwhat time is the call?");
    expect(sent.map((call) => call.method)).toEqual(["thread/fork", "turn/start", "thread/unsubscribe"]);
  });

  it("stops the fork and fails when it starts any tool, so the reply falls back", async () => {
    const { forks, sent } = appServer((_id, note) => note("item/started", { item: { type: "mcpToolCall" } }));
    await expect(ask(forks)).rejects.toThrow("the fork started a mcpToolCall item");
    expect(sent).toContainEqual({ method: "turn/interrupt", params: { threadId: "fork-1", turnId: "fork-turn-1" } });
  });

  it("fails when the fork asks the client for anything, and leaves other threads' messages alone", async () => {
    const { forks } = appServer(() => undefined);
    const answer = ask(forks);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(forks.consumesNotification({ method: "item/started", params: { threadId: "main", item: { type: "commandExecution" } } })).toBe(false);
    expect(forks.endsOnRequest({ id: 7, method: "item/tool/requestUserInput", params: { threadId: "fork-1" } })).toBe(true);
    await expect(answer).rejects.toThrow("the fork asked the client: item/tool/requestUserInput");
  });

  it("fails and stops the fork when aborted while it runs", async () => {
    const { forks, sent } = appServer(() => undefined);
    const abort = new AbortController();
    const answer = ask(forks, abort.signal);
    await new Promise((resolve) => setTimeout(resolve, 0));
    abort.abort();
    await expect(answer).rejects.toThrow("aborted");
    expect(sent.map((call) => call.method)).toContain("turn/interrupt");
  });

  it("still declines the fork's requests and swallows its messages after it answered", async () => {
    const { forks } = appServer((_id, note) => {
      note("item/completed", { item: { type: "agentMessage", text: "8 AM." } });
      note("turn/completed", { turn: { id: "fork-turn-1", status: "completed" } });
    });
    expect(await ask(forks)).toBe("8 AM.");
    expect(forks.endsOnRequest({ id: 9, method: "item/tool/call", params: { threadId: "fork-1", tool: "send_message" } })).toBe(true);
    expect(forks.consumesNotification({ method: "item/started", params: { threadId: "fork-1", item: { type: "mcpToolCall" } } })).toBe(true);
    expect(forks.endsOnRequest({ id: 10, method: "item/tool/call", params: { threadId: "main" } })).toBe(false);
  });

  it("fails when the fork's turn did not complete, even after it wrote something", async () => {
    const { forks } = appServer((_id, note) => {
      note("item/completed", { item: { type: "agentMessage", text: "Half an answer" } });
      note("turn/completed", { turn: { id: "fork-turn-1", status: "failed" } });
    });
    await expect(ask(forks)).rejects.toThrow("the fork's turn ended failed");
  });

  it("refuses a fork that comes back as the running thread and leaves that thread alone", async () => {
    const { forks, sent } = appServer(() => undefined, () => ({ thread: { id: "main" } }));
    await expect(ask(forks)).rejects.toThrow("Codex returned the running thread as the fork");
    expect(sent.map((call) => call.method)).toEqual(["thread/fork"]);
  });

  it("only unsubscribes when aborted before the fork's turn started", async () => {
    const { forks, sent } = appServer(() => undefined);
    const abort = new AbortController();
    abort.abort();
    await expect(ask(forks, abort.signal)).rejects.toThrow("aborted");
    expect(sent.map((call) => call.method)).toEqual(["thread/fork", "thread/unsubscribe"]);
    expect(forks.endsOnRequest({ id: 11, method: "item/tool/call", params: { threadId: "fork-1" } })).toBe(true);
  });

  it("never passes on what Codex said when it refused the fork", async () => {
    const { forks } = appServer(() => undefined, () => { throw new Error("invalid transport in mcp_servers.notes: token canary-5150"); });
    await expect(ask(forks)).rejects.toThrow(/^Codex refused to fork the thread$/);
  });
});

describe("the MCP servers a fork turns off", () => {
  it("joins the configured servers with the thread's own", () => {
    expect(mcpCatalog({ notes: { url: "https://mcp.example.test" } }, { agents: { command: "node", args: [] } }))
      .toEqual({ notes: { url: "https://mcp.example.test" }, agents: { command: "node", args: [] } });
  });

  it("keeps a server named __proto__, so the fork turns it off too", async () => {
    const catalog = mcpCatalog(JSON.parse('{"__proto__":{"command":"node","args":["odd.js"]}}'))!;
    expect(Object.keys(catalog)).toEqual(["__proto__"]);
    const { forks, sent } = appServer((_id, note) => {
      note("item/completed", { item: { type: "agentMessage", text: "8 AM." } });
      note("turn/completed", { turn: { id: "fork-turn-1", status: "completed" } });
    });
    await forks.ask({ threadId: "main", mcpServers: catalog, question: "when?", history: [], signal: new AbortController().signal });
    expect(JSON.stringify(sent[0]!.params.config)).toBe('{"mcp_servers":{"__proto__":{"command":"node","args":["odd.js"],"enabled":false}}}');
  });

  it("is unknown when either list is not a table of entries", () => {
    expect(mcpCatalog(["notes"])).toBeNull();
    expect(mcpCatalog({ notes: "https://mcp.example.test" })).toBeNull();
    expect(mcpCatalog(null)).toBeNull();
  });
});
