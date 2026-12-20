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

export function codexSideForks(request: Request) {
  const forks = new Map<string, { message: (msg: any) => void; fail: (why: string) => void }>();
  return {
    async ask(input: { threadId: string; mcpServers: Record<string, unknown>; question: string; history: readonly SideExchange[]; signal: AbortSignal }): Promise<string> {
      const mcp_servers = Object.fromEntries(Object.entries(input.mcpServers).map(([name, entry]) => [name, { ...(entry as object), enabled: false }]));
      const forked = await request("thread/fork", { threadId: input.threadId, ephemeral: true, excludeTurns: true, approvalPolicy: "never", sandbox: "read-only", config: { mcp_servers } });
      const forkId: unknown = forked?.thread?.id;
      if (typeof forkId !== "string") throw new Error("Codex did not fork the thread");
      return new Promise<string>((resolve, reject) => {
        let answer = "";
        let forkTurn: string | undefined;
        let settled = false;
        const finish = (error: Error | null) => {
          if (settled) return;
          settled = true;
          forks.delete(forkId);
          input.signal.removeEventListener("abort", onAbort);
          if (error) void request("turn/interrupt", { threadId: forkId, turnId: forkTurn }).catch(() => undefined);
          void request("thread/unsubscribe", { threadId: forkId }).catch(() => undefined);
          if (error) reject(error);
          else resolve(answer);
        };
        const onAbort = () => finish(new Error("side question aborted"));
        forks.set(forkId, {
          message: (msg) => {
            const p = msg.params ?? {};
            if (msg.method === "item/started" && !ANSWER_ITEMS.has(p.item?.type)) finish(new Error(`the fork started a ${String(p.item?.type)} item`));
            else if (msg.method === "item/completed" && p.item?.type === "agentMessage" && typeof p.item.text === "string") answer = p.item.text;
            else if (msg.method === "turn/completed") finish(answer.trim() ? null : new Error("the fork gave no answer"));
          },
          fail: (why) => finish(new Error(why)),
        });
        if (input.signal.aborted) return onAbort();
        input.signal.addEventListener("abort", onAbort, { once: true });
        request("turn/start", { threadId: forkId, input: [{ type: "text", text: withHistory(input.question, input.history) }] })
          .then((started) => { forkTurn = started?.turn?.id; }, (error: unknown) => finish(error instanceof Error ? error : new Error(String(error))));
      });
    },
    /** Consumes a notification about a fork; false for every other. */
    notification(msg: any): boolean {
      const fork = forks.get(msg?.params?.threadId);
      if (!fork) return false;
      fork.message(msg);
      return true;
    },
    /** True for a fork's own request to the client, which ends that side question; the caller refuses the request. */
    serverRequest(msg: any): boolean {
      const fork = forks.get(msg?.params?.threadId);
      if (!fork) return false;
      fork.fail(`the fork asked the client: ${String(msg.method)}`);
      return true;
    },
  };
}
