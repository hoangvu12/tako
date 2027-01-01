import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { AiFails, type PretendAi, type Turn } from "./pretend-ai.ts";
import { SignedOut } from "./pretend-checking-ai.ts";

interface Said { role: string; content: string | { text?: string }[] | null; tool_call_id?: string }
interface Asked { model: string; stream?: boolean; messages: Said[]; tools?: { function: { name: string } }[] }

const wordsOf = ({ content }: Said) => Array.isArray(content) ? content.map(({ text }) => text ?? "").join("\n") : content ?? "";
const saidSinceTheLastAnswer = (messages: Said[]) => messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1).map(wordsOf).join("\n\n");

class TurnOverTheWeb implements Turn {
  readonly signedInAs = "the web AI";
  readonly isInFastMode = false;
  static #made = 0;
  readonly #resultOf: Map<string, TurnOverTheWeb>;
  readonly #tools: string[];
  readonly #ai: PretendAi;
  #reply: ServerResponse;
  heard: string;
  knows: string;
  #result = Promise.withResolvers<string>();

  constructor(reply: ServerResponse, tools: string[], resultOf: Map<string, TurnOverTheWeb>, ai: PretendAi, messages: Said[]) {
    this.heard = saidSinceTheLastAnswer(messages);
    this.knows = JSON.stringify(messages);
    this.#ai = ai;
    this.#reply = reply;
    this.#tools = tools;
    this.#resultOf = resultOf;
  }

  get worksIn(): never {
    throw new Error("an AI by address works in no folder; give the bot the pretend Claude program");
  }

  async uses(tool: string, input: Record<string, unknown>): Promise<string> {
    this.#result = Promise.withResolvers();
    this.#resultOf.set(this.#calls(tool, input), this);
    return (JSON.parse(await this.#ai.waitsFor(tool, this.#result.promise)) as { result: string }).result;
  }

  goesOn(result: string, reply: ServerResponse, messages: Said[]): void {
    this.heard += `\n${saidSinceTheLastAnswer(messages)}`;
    this.knows = JSON.stringify(messages);
    this.#reply = reply;
    this.#result.resolve(result);
  }

  mayRun(): Promise<boolean> {
    throw new Error("an AI behind a key has no steps of its own, only Tako's tools");
  }

  writes(piece: string): void {
    this.#sends({ content: piece }, null);
  }

  says(text: string): void {
    const isWritingAlready = this.#reply.headersSent;
    if (!isWritingAlready && this.#offered("send_message")) this.#calls("send_message", { text, end_turn: true });
    else this.#streams({ content: text }, "stop");
  }

  #offered(tool: string): string | undefined {
    return this.#tools.find((name) => name === tool || name.endsWith(`_${tool}`));
  }

  #calls(tool: string, input: Record<string, unknown>): string {
    const id = `call-${++TurnOverTheWeb.#made}`;
    const offered = this.#offered(tool);
    const asked = offered ? { name: offered, arguments: JSON.stringify(input) } : { name: "agents_use_tool", arguments: JSON.stringify({ name: tool.replace(/^agents_/, ""), arguments: input }) };
    this.#streams({ tool_calls: [{ index: 0, id, type: "function", function: asked }] }, "tool_calls");
    return id;
  }

  #streams(said: Record<string, unknown>, ending: "stop" | "tool_calls"): void {
    this.#sends(said, null);
    this.#sends({}, ending);
    this.#reply.end("data: [DONE]\n\n");
  }

  #sends(delta: Record<string, unknown>, finish_reason: "stop" | "tool_calls" | null): void {
    if (!this.#reply.headersSent) this.#reply.writeHead(200, { "content-type": "text/event-stream" });
    this.#reply.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  }
}

export class PretendWebAi {
  readonly #ai: PretendAi;
  readonly #resultOf = new Map<string, TurnOverTheWeb>();
  readonly #server: Server;
  readonly keysUsed: string[] = [];
  readonly #refusedKeys = new Set<string>();

  constructor(ai: PretendAi) {
    this.#ai = ai;
    this.#server = createServer((request, reply) => void this.#answers(request, reply).catch((error: Error) => {
      const failsOnPurpose = error instanceof SignedOut ? 401 : error instanceof AiFails ? 403 : undefined;
      if (!failsOnPurpose) ai.refuses(new Error(`${request.method} ${request.url}: ${error.message}`, { cause: error }));
      reply.writeHead(failsOnPurpose ?? 400, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: error.message } }));
    }));
  }

  async opens(): Promise<string> {
    await new Promise<void>((resolve) => this.#server.listen(0, "127.0.0.1", resolve));
    return this.address;
  }

  get address(): string {
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}/v1`;
  }

  doesNotKnowTheKey(key: string): void {
    this.#refusedKeys.add(key);
  }

  closes(): void {
    this.#server.closeAllConnections();
    this.#server.close();
  }

  async #answers(request: IncomingMessage, reply: ServerResponse): Promise<void> {
    const key = request.headers.authorization?.replace("Bearer ", "") ?? "none";
    if (this.#refusedKeys.has(key)) return void reply.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Incorrect API key provided", code: "invalid_api_key" } }));
    if (request.method === "GET") {
      const isModelList = request.url === "/v1/models";
      reply.writeHead(isModelList ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify(isModelList ? { data: this.#ai.models.map((id) => ({ id })) } : {}));
      return;
    }
    const given = await text(request);
    this.keysUsed.push(key);
    this.#ai.everythingGiven += given;
    const { model, stream, messages, tools = [] } = JSON.parse(given) as Asked;
    const newest = wordsOf(messages.at(-1)!);
    if (!stream) {
      const content = await this.#ai.answerToSideRequest(messages.map(wordsOf).join("\n"));
      reply.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }));
      return;
    }
    const result = messages.findLast(({ tool_call_id }) => tool_call_id !== undefined && this.#resultOf.has(tool_call_id));
    if (result) {
      const turn = this.#resultOf.get(result.tool_call_id!)!;
      this.#resultOf.delete(result.tool_call_id!);
      this.#ai.hears(`${model} got back`, wordsOf(result).slice(0, 300));
      turn.goesOn(wordsOf(result), reply, messages);
      return;
    }
    const answer = this.#ai.answerTo(model, newest);
    const turn = new TurnOverTheWeb(reply, tools.map((tool) => tool.function.name), this.#resultOf, this.#ai, messages);
    turn.says(await answer(turn));
  }
}
