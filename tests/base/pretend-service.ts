import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { onTestFinished } from "vite-plus/test";
import { SignInOfAService } from "./sign-in-of-a-service.ts";
import { withinTimeLeft } from "./time-left.ts";
import { complain, onRedTell } from "./witness.ts";

interface Asked { id?: number; method: string; params: { name: string; arguments: Record<string, unknown>; protocolVersion: string } }

export class PretendService {
  readonly name: string;
  readonly got: { tool: string; input: Record<string, unknown> }[] = [];
  readonly #tools: Readonly<Record<string, "reads" | "changes">>;
  readonly #signIn: SignInOfAService | undefined;
  #hangs = false;
  readonly #server = createServer((request, reply) => void (async () => {
    if (this.#signIn && !this.#signIn.knows(request)) return await this.#signIn.answers(request, reply);
    if (request.method !== "POST") return void reply.writeHead(405).end();
    const asked = await json(request) as Asked;
    if (this.#hangs) return;
    if (asked.id === undefined) return void reply.writeHead(202).end();
    const result = await this.#answerTo(asked);
    reply.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: asked.id, result }));
  })().catch((error: Error) => complain(new Error(`the pretend service "${this.name}" refused: ${error.message}`))));
  #gotOne = Promise.withResolvers<void>();
  #mayAnswerNext = Promise.resolve();

  constructor(name: string, tools: Readonly<Record<string, "reads" | "changes">>, asks?: "asks for a sign-in") {
    this.name = name;
    if (asks) this.#signIn = new SignInOfAService();
    this.#tools = tools;
    onRedTell(() => `The pretend service "${name}" got: ${JSON.stringify(this.got)}`);
  }

  async opens(): Promise<string> {
    this.#server.listen(0, "127.0.0.1");
    await once(this.#server, "listening");
    onTestFinished(() => {
      this.#server.closeAllConnections();
      this.#server.close();
    });
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}/mcp`;
  }

  holdsItsNextAnswer(): void {
    this.#mayAnswerNext = new Promise(() => {});
    this.#gotOne = Promise.withResolvers();
  }

  hangsFromNowOn(): void {
    this.#hangs = true;
  }

  async getsOne(): Promise<void> {
    await withinTimeLeft(`the pretend service "${this.name}" gets something`, this.#gotOne.promise);
  }

  async #answerTo({ method, params }: Asked): Promise<unknown> {
    if (method === "initialize") return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: this.name, version: "1" } };
    if (method === "tools/list") return { tools: Object.entries(this.#tools).map(([name, does]) => ({ name, description: name, inputSchema: { type: "object" }, annotations: { readOnlyHint: does === "reads" } })) };
    if (method !== "tools/call") throw new Error(`it does not know ${method}`);
    if (!Object.hasOwn(this.#tools, params.name)) return { isError: true, content: [{ type: "text", text: `Unknown tool: ${params.name}` }] };
    this.got.push({ tool: params.name, input: params.arguments });
    this.#gotOne.resolve();
    const mayAnswer = this.#mayAnswerNext;
    this.#mayAnswerNext = Promise.resolve();
    await mayAnswer;
    return { content: [{ type: "text", text: "Done." }] };
  }
}
