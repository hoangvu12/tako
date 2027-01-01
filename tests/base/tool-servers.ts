import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export type ToolServer = { url: string; headers: Record<string, string> } | { command: string; args: string[]; env: Record<string, string> };
export interface ToolResult { isError?: boolean; content: { text: string }[] }

type Params = Record<string, unknown>;
type Asks = (method: string, params: Params, signal: AbortSignal) => Promise<unknown>;
interface Answer { id?: number; result?: unknown; error?: { message: string } }

const START = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "pretend", version: "1" } };

const resultOf = ({ result, error }: Answer): unknown => {
  if (error) throw new Error(`a tool server of Tako refused: ${error.message}`);
  return result;
};

const overHttp = (url: string, headers: Record<string, string>): Asks => async (method, params, signal) => {
  const response = await fetch(url, {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return resultOf(await response.json() as Answer);
};

const asAProgram = (command: string, args: string[], env: Record<string, string>, programEnds: AbortSignal): Asks => {
  const server = spawn(command, args, { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "ignore"], signal: programEnds });
  for (const part of [server, server.stdin]) part.on("error", () => {});
  const waiting = new Map<number, (answer: Answer) => void>();
  const says = (message: Params) => { server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`); };
  createInterface({ input: server.stdout }).on("line", (line) => {
    const answer = JSON.parse(line) as Answer;
    if (answer.id !== undefined) waiting.get(answer.id)?.(answer);
  });
  let asked = 0;
  says({ id: asked, method: "initialize", params: START });
  says({ method: "notifications/initialized" });
  return async (method, params) => {
    const id = ++asked;
    const answer = new Promise<Answer>((resolve) => waiting.set(id, resolve));
    says({ id, method, params });
    return resultOf(await answer);
  };
};

export class ToolServers {
  readonly #servers: readonly ToolServer[];
  readonly #programEnds: AbortSignal;
  #offered: Promise<Map<string, Asks>> | undefined;

  constructor(servers: readonly ToolServer[], programEnds: AbortSignal) {
    this.#servers = servers;
    this.#programEnds = programEnds;
  }

  async has(tool: string): Promise<boolean> {
    return (await this.#offers()).has(tool);
  }

  async uses(tool: string, input: Params, signal: AbortSignal): Promise<ToolResult> {
    const offered = await this.#offers(), asks = offered.get(tool), asksForOneThatIsNotListed = offered.get("use_tool");
    if (asks) return await asks("tools/call", { name: tool, arguments: input }, signal) as ToolResult;
    if (asksForOneThatIsNotListed) return await asksForOneThatIsNotListed("tools/call", { name: "use_tool", arguments: { name: tool, arguments: input } }, signal) as ToolResult;
    throw new Error(`Tako gave this turn no tool ${tool}`);
  }

  async #offers(): Promise<Map<string, Asks>> {
    this.#offered ??= Promise.all(this.#servers.map(async (server) => {
      const asks = "url" in server ? overHttp(server.url, server.headers) : asAProgram(server.command, server.args, server.env, this.#programEnds);
      const { tools } = await asks("tools/list", {}, this.#programEnds) as { tools: { name: string }[] };
      return tools.map(({ name }) => [name, asks] as const);
    })).then((lists) => new Map(lists.flat()));
    return await this.#offered;
  }
}
