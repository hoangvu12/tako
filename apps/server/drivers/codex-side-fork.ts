// A side question on Codex (app-server 0.177.4): `thread/fork` of the live thread, ephemeral (which needs
// `excludeTurns: true`), carries the running turn's finished items and its prompt cache, and answers one `turn/start`
// while the parent turn runs on. The fork shares the process's MCP servers unless its `config` turns each one off,
// and an override needs the server's whole entry or the fork fails with "invalid transport".
import type { SideExchange } from "../contracts.ts";

type Request = (method: string, params: unknown) => Promise<any>;

const ANSWER_ITEMS = new Set(["userMessage", "agentMessage", "reasoning"]);

function withHistory(question: string, history: readonly SideExchange[]): string {
  if (!history.length) return question;
  return `${history.map((exchange) => `Earlier side question: ${exchange.question}\nYour reply: ${exchange.response}`).join("\n\n")}\n\n${question}`;
}

const threadOf = (msg: any): unknown => msg?.params?.threadId ?? msg?.params?.conversationId;

export type McpCatalog = Record<string, Record<string, unknown>>;

export function mcpCatalog(...sources: unknown[]): McpCatalog | null {
  const catalog: McpCatalog = Object.create(null);
  for (const servers of sources) {
    if (servers === undefined) continue;
    if (!servers || typeof servers !== "object" || Array.isArray(servers)) return null;
    for (const [name, entry] of Object.entries(servers)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
      catalog[name] = { ...catalog[name], ...(entry as Record<string, unknown>) };
    }
  }
  return catalog;
}

export function codexSideForks(request: Request, everyFork: Set<string>) {
  const live = new Map<string, { message: (msg: any) => void; fail: (why: string) => void }>();
  return {
    async ask(input: { threadId: string; mcpServers: McpCatalog; question: string; history: readonly SideExchange[]; signal: AbortSignal }): Promise<string> {
      const mcp_servers = Object.fromEntries(Object.entries(input.mcpServers).map(([name, entry]) => [name, { ...entry, enabled: false }]));
      const forked = await request("thread/fork", { threadId: input.threadId, ephemeral: true, excludeTurns: true, approvalPolicy: "never", sandbox: "read-only", config: { mcp_servers } })
        .catch(() => { throw new Error("Codex refused to fork the thread"); });
      const forkId: unknown = forked?.thread?.id;
      if (typeof forkId !== "string" || !forkId) throw new Error("Codex did not fork the thread");
      if (forkId === input.threadId) throw new Error("Codex returned the running thread as the fork");
      everyFork.add(forkId);
      return new Promise<string>((resolve, reject) => {
        let answer = "";
        let forkTurn: string | undefined;
        let failed = false;
        let settled = false;
        const interrupt = () => void request("turn/interrupt", { threadId: forkId, turnId: forkTurn }).catch(() => undefined);
        const finish = (error: Error | null) => {
          if (settled) return;
          settled = true;
          failed = error !== null;
          live.delete(forkId);
          input.signal.removeEventListener("abort", onAbort);
          if (failed && forkTurn) interrupt();
          void request("thread/unsubscribe", { threadId: forkId }).catch(() => undefined);
          if (error) reject(error);
          else resolve(answer);
        };
        const onAbort = () => finish(new Error("side question aborted"));
        live.set(forkId, {
          message: (msg) => {
            const p = msg.params ?? {};
            if (msg.method === "item/started" && !ANSWER_ITEMS.has(p.item?.type)) finish(new Error(`the fork started a ${String(p.item?.type)} item`));
            else if (msg.method === "item/completed" && p.item?.type === "agentMessage" && typeof p.item.text === "string") answer = p.item.text;
            else if (msg.method === "turn/completed" && p.turn?.status !== undefined && p.turn.status !== "completed") finish(new Error(`the fork's turn ended ${String(p.turn.status)}`));
            else if (msg.method === "turn/completed") finish(answer.trim() ? null : new Error("the fork gave no answer"));
          },
          fail: (why) => finish(new Error(why)),
        });
        if (input.signal.aborted) return onAbort();
        input.signal.addEventListener("abort", onAbort, { once: true });
        request("turn/start", { threadId: forkId, input: [{ type: "text", text: withHistory(input.question, input.history) }] })
          .then((started) => {
            forkTurn = started?.turn?.id;
            if (failed && forkTurn) interrupt();
          }, (error: unknown) => finish(error instanceof Error ? error : new Error(String(error))));
      });
    },
    consumesNotification(msg: any): boolean {
      const threadId = threadOf(msg);
      if (typeof threadId !== "string" || !everyFork.has(threadId)) return false;
      live.get(threadId)?.message(msg);
      return true;
    },
    endsOnRequest(msg: any): boolean {
      const threadId = threadOf(msg);
      if (typeof threadId !== "string" || !everyFork.has(threadId)) return false;
      live.get(threadId)?.fail(`the fork asked the client: ${String(msg.method)}`);
      return true;
    },
  };
}
