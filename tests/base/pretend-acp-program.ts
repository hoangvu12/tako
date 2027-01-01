import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { EngineAi } from "./person.ts";
import { PretendEngine, type Session, type Started, type Words } from "./pretend-engine.ts";
import { ToolServers, type ToolServer } from "./tool-servers.ts";
import { TwoWayTalk } from "./two-way-talk.ts";

interface Mounted { url?: string; headers?: { name: string; value: string }[]; command?: string; args?: string[]; env?: { name: string; value: string }[] }

const byName = (pairs: { name: string; value: string }[] = []) => Object.fromEntries(pairs.map(({ name, value }) => [name, value]));

export class PretendAcpProgram extends PretendEngine {
  readonly #wordToTalk: string;
  readonly program: string;
  readonly chosen: EngineAi;
  override readonly instances: Record<string, unknown>;

  constructor(program: string, id: string, wordToTalk = "acp", instances: Record<string, unknown> = {}) {
    super();
    this.#wordToTalk = wordToTalk;
    this.program = program;
    this.chosen = { id };
    this.instances = instances;
  }

  static addedByThePerson(): PretendAcpProgram {
    return new PretendAcpProgram("their-program", "theirProgram", "acp", { theirProgram: { driver: "customAcp", displayName: "Their program", config: { cli: "their-program acp" } } });
  }

  protected saysAtOnce(words: string[]): string | undefined {
    if (words.includes("--version")) return "1.0.0\n";
    if (words[0] === "status") return JSON.stringify({ isAuthenticated: true });
    return words.includes(this.#wordToTalk) ? undefined : "";
  }

  protected async talks({ words, startedIn, ends }: Started, hears: AsyncIterable<Words>, says: (words: Words) => void): Promise<void> {
    const talk = new TwoWayTalk(says), addedAtTheStart = words.find((word) => word.startsWith("@"))?.slice(1);
    const sessions = new Map<string, Session>(), modelAtTheStart = words.includes("-m") ? words[words.indexOf("-m") + 1]! : this.ai.models[0]!;
    const offers = (currentValue: string) => ({ configOptions: [{ id: "model", name: "Model", category: "model", type: "select", currentValue, options: this.ai.models.map((value) => ({ value, name: value })) }] });
    const opens = (id: string, { cwd = startedIn, mcpServers }: { cwd?: string; mcpServers: Mounted[] }) => {
      const tools = addedAtTheStart ? Object.values((JSON.parse(readFileSync(addedAtTheStart, "utf8")) as { mcpServers: Record<string, ToolServer> }).mcpServers) : mcpServers.map(({ url, headers, command, args = [], env }) => url ? { url, headers: byName(headers) } : { command: command!, args, env: byName(env) });
      sessions.set(id, { id, programEnds: ends, model: modelAtTheStart, worksIn: cwd, tools: new ToolServers(tools, ends) });
      return { sessionId: id, ...offers(modelAtTheStart) };
    };
    await talk.answers(hears, {
      initialize: () => ({ protocolVersion: 1, agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } }, authMethods: [] }),
      "session/new": (params) => {
        const id = randomUUID();
        this.opensSession(id);
        return opens(id, params as { mcpServers: Mounted[] });
      },
      "session/load": (params) => opens(params.sessionId, params as { mcpServers: Mounted[] }),
      "session/set_config_option": ({ sessionId, value }) => {
        sessions.get(sessionId)!.model = value;
        return offers(value);
      },
      "session/set_model": ({ sessionId, modelId }) => {
        sessions.get(sessionId)!.model = modelId;
      },
      "session/cancel": ({ sessionId }) => this.isStopped(sessionId),
      "session/prompt": async ({ sessionId, prompt }) => {
        const said = (prompt as { text?: string }[]).map(({ text = "" }) => text).join("\n");
        const ended = await this.takesTurn(sessions.get(sessionId)!, said, {
          says: (text) => talk.tells("session/update", { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } }),
          reports: (title) => talk.tells("session/update", { sessionId, update: { sessionUpdate: "tool_call", toolCallId: randomUUID(), title, kind: "other", status: "completed" } }),
          mayRun: async (command) => {
            const { outcome } = await talk.asks("session/request_permission", {
              sessionId,
              toolCall: { toolCallId: randomUUID(), title: command, kind: "execute", status: "pending", rawInput: { command } },
              options: [{ optionId: "yes", name: "Yes", kind: "allow_once" }, { optionId: "no", name: "No", kind: "reject_once" }],
            });
            return outcome.optionId === "yes";
          },
        });
        return { stopReason: ended === "stopped" ? "cancelled" : "end_turn" };
      },
    });
  }
}
