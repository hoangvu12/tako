import { randomUUID } from "node:crypto";
import { PretendEngine, type Session, type Started, type Words } from "./pretend-engine.ts";
import { ToolServers, type ToolServer } from "./tool-servers.ts";
import { TwoWayTalk } from "./two-way-talk.ts";

interface Mounted { url?: string; bearer_token_env_var?: string; env_http_headers?: Record<string, string>; command?: string; args?: string[]; env_vars?: string[]; env?: Record<string, string> }
interface ThreadWanted { threadId?: string; model: string; cwd: string; sandbox?: string; permissions?: string }

const A_SETTING_OF_A_TOOL_SERVER = /^mcp_servers\.([^.=]+)\.([^.=]+)=(.*)$/s;
const readsToml = (value: string): unknown => JSON.parse(value.startsWith("{") ? value.replaceAll(/("[^"]*")\s*=\s*/g, "$1:").replaceAll(/([{,]\s*)([\w-]+)\s*=\s*/g, '$1"$2":') : value);

function toolServersIn({ words, env }: Started): (ToolServer & { name: string })[] {
  const mounted: Record<string, Record<string, unknown>> = {};
  for (const word of words) {
    const [, name, setting, value] = A_SETTING_OF_A_TOOL_SERVER.exec(word) ?? [];
    if (name) (mounted[name] ??= {})[setting!] = readsToml(value!);
  }
  return Object.entries(mounted as Record<string, Mounted>).map(([name, { url, bearer_token_env_var: token, env_http_headers: headers = {}, command, args = [], env_vars: names = [], env: own = {} }]) => ({ name, ...(url
    ? { url, headers: { ...(token ? { authorization: `Bearer ${env[token]}` } : {}), ...Object.fromEntries(Object.entries(headers).map(([header, name]) => [header, env[name]!])) } }
    : { command: command!, args, env: { ...Object.fromEntries(names.map((name) => [name, env[name]!])), ...own } }) }));
}

export class PretendCodex extends PretendEngine {
  readonly program = "codex";
  readonly chosen = { id: "codex" };

  protected saysAtOnce(words: string[]): string | undefined {
    if (words[0] === "--version") return "codex-cli 0.181.0\n";
    if (words[0] === "login") return "Logged in using ChatGPT\n";
    return words.includes("app-server") ? undefined : "";
  }

  protected async talks(started: Started, hears: AsyncIterable<Words>, says: (words: Words) => void): Promise<void> {
    const talk = new TwoWayTalk(says), threads = new Map<string, Session>(), mounted = toolServersIn(started), tools = new ToolServers(mounted, started.ends);
    const opens = (id: string, { model, cwd, sandbox, permissions }: ThreadWanted) => {
      threads.set(id, { id, programEnds: started.ends, model, worksIn: cwd, tools });
      for (const { name } of mounted) talk.tells("mcpServer/startupStatus/updated", { threadId: id, name, status: "ready", error: null });
      const type = sandbox === "danger-full-access" ? "dangerFullAccess" : sandbox === "workspace-write" ? "workspaceWrite" : "readOnly";
      return { thread: { id }, model, sandbox: { type }, ...(permissions ? { activePermissionProfile: { id: permissions, extends: null } } : {}) };
    };
    await talk.answers(hears, {
      initialize: () => ({ userAgent: "pretend" }),
      "model/list": () => ({ data: this.ai.models.map((id, index) => ({ id, displayName: id, hidden: false, isDefault: index === 0 })), nextCursor: null }),
      "account/read": () => ({ account: { type: "chatgpt", email: "ada@example.com", planType: "pro" }, requiresOpenaiAuth: true }),
      "config/read": () => ({ config: {}, origins: {} }),
      "thread/start": (params) => {
        const id = randomUUID();
        this.opensSession(id);
        return opens(id, params as ThreadWanted);
      },
      "thread/resume": (params) => opens(params.threadId, params as ThreadWanted),
      "turn/interrupt": ({ threadId }) => this.isStopped(threadId),
      "turn/start": ({ threadId, input }) => {
        const turn = { id: randomUUID() }, turnId = turn.id;
        const said = (input as { text?: string }[]).map(({ text = "" }) => text).join("\n");
        talk.tells("turn/started", { threadId, turn });
        void this.takesTurn(threads.get(threadId)!, said, {
          says: (text) => talk.tells("item/completed", { threadId, turnId, item: { type: "agentMessage", id: randomUUID(), text } }),
          mayRun: async (command) => (await talk.asks("item/commandExecution/requestApproval", { threadId, turnId, itemId: randomUUID(), command, cwd: threads.get(threadId)!.worksIn })).decision === "accept",
        }).then((ended) => talk.tells("turn/completed", { threadId, turn: { ...turn, status: ended === "stopped" ? "interrupted" : "completed" } }), (error: Error) => this.ai.refuses(error));
        return { turn };
      },
    });
  }
}
