import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PretendEngine, type Session, type Started, type Words } from "./pretend-engine.ts";
import { ToolServers, type ToolServer } from "./tool-servers.ts";

type Mounted = { url?: string; headers?: Record<string, string>; command?: string; args?: string[]; env?: Record<string, string> };
interface Config { mcpServers?: Record<string, Mounted>; toolScope?: unknown; scopeReadyPath?: string }

const PROVIDER = "pretend", USAGE = { input: 10, output: 5 };

function toolServersIn({ env }: Started): ToolServer[] {
  if (!env.TAKO_MCP_CONFIG || !existsSync(env.TAKO_MCP_CONFIG)) return [];
  const { mcpServers = {}, toolScope, scopeReadyPath } = JSON.parse(readFileSync(env.TAKO_MCP_CONFIG, "utf8")) as Config;
  if (scopeReadyPath) writeFileSync(scopeReadyPath, JSON.stringify({ ok: true, toolScope }));
  return Object.values(mcpServers).map(({ url, headers = {}, command, args = [], env: own = {} }) => url ? { url, headers } : { command: command!, args, env: own });
}

export class PretendPi extends PretendEngine {
  readonly program = "pi";
  readonly chosen = { id: "pi", provider: PROVIDER };

  protected saysAtOnce(words: string[]): string | undefined {
    return words.includes("rpc") ? undefined : "1.12.0\n";
  }

  protected async talks(started: Started, hears: AsyncIterable<Words>, says: (words: Words) => void): Promise<void> {
    const asked = new Map<string, (isAllowed: boolean) => void>();
    const session: Session = { id: "", programEnds: started.ends, model: this.ai.models[0]!, worksIn: started.startedIn, tools: new ToolServers(toolServersIn(started), started.ends) };
    const knows: Record<string, (words: Record<string, any>) => object | void> = {
      get_available_models: () => ({ models: this.ai.models.map((id) => ({ provider: PROVIDER, id, name: id })) }),
      get_state: () => ({ sessionId: session.id, sessionFile: session.id, isStreaming: false }),
      new_session: () => {
        session.id = join(started.env.HOME!, `${randomUUID()}.jsonl`);
        writeFileSync(session.id, "");
        this.opensSession(session.id);
        return { cancelled: false };
      },
      switch_session: ({ sessionPath }) => {
        session.id = sessionPath;
        return { cancelled: false };
      },
      set_model: ({ provider, modelId }) => {
        session.model = modelId;
        return { provider, id: modelId };
      },
      set_thinking_level: () => ({}),
      abort: () => {
        this.isStopped(session.id);
        return {};
      },
      extension_ui_response: ({ id, confirmed }) => asked.get(id)?.(confirmed === true),
      prompt: () => ({}),
    };
    for await (const words of hears) {
      const { id, type, message } = words as { id?: string; type: string; message: string };
      const data = knows[type]?.(words);
      if (data) says({ type: "response", command: type, success: true, data, ...(id ? { id } : {}) });
      else if (!knows[type]) says({ type: "response", command: type, success: false, error: `Unknown command: ${type}`, ...(id ? { id } : {}) });
      if (type !== "prompt") continue;
      says({ type: "agent_start" });
      says({ type: "turn_start" });
      void this.takesTurn(session, message, {
        says: (text) => says({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: text } }),
        mayRun: async (command) => {
          const request = randomUUID(), answer = new Promise<boolean>((resolve) => asked.set(request, resolve));
          says({ type: "extension_ui_request", id: request, method: "confirm", title: "tako:step", message: JSON.stringify({ tool: "bash", input: { command } }) });
          return await answer;
        },
      }).then((ended) => {
        says({ type: "turn_end", message: { stopReason: ended === "stopped" ? "cancelled" : "end_turn", usage: USAGE }, usage: USAGE });
        says({ type: "agent_end" });
      }, (error: Error) => this.ai.refuses(error));
    }
  }
}
