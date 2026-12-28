import { randomUUID } from "node:crypto";

import { isRecord } from "../../../../packages/shared/json.ts";
import type { ThinksPick } from "../../../../packages/shared/voice-presets.ts";
import { EFFORT_LEVELS, type EffortLevel } from "../../../../packages/shared/wire.ts";
import type { ModelSelection } from "../../contracts.ts";
import type { SelectableInstance } from "../../default-model-selection.ts";
import type { ChatToolDefinition } from "../../drivers/chat-mcp-tools.ts";
import type { McpAnswer } from "../../session-mcp.ts";
import { hasFastMode } from "../../turn-route.ts";
import type { CallTool } from "../look-ups/contract.ts";
import type { ThinkerEvent, ThinkerLine } from "./contract.ts";

export const CALL_SERVER = "tako_voice_call";
export class NotHeard extends Error {}
export const TALKED_OVER = "The user talked over you before this function answered. What it started goes on.";

export type PickedModel = Pick<ModelSelection, "model" | "effort" | "variant" | "fastMode">;
type Engine = Pick<SelectableInstance, "models" | "capabilities">;

function lowestLevel({ models, capabilities }: Engine, model: string): EffortLevel | undefined {
  const levels = capabilities?.effortByModel ? models.options.find(({ id }) => id === model)?.effortLevels : capabilities?.effortLevels;
  return EFFORT_LEVELS.find((level) => levels?.includes(level));
}

export function pickedModel(engine: Engine, model: string, pick?: ThinksPick): PickedModel {
  const effort = pick?.effort ?? (pick?.variant ? undefined : lowestLevel(engine, model));
  return {
    model,
    ...(effort ? { effort } : {}),
    ...(pick?.variant ? { variant: pick.variant } : {}),
    ...(pick?.fastMode && hasFastMode(engine.models, model) ? { fastMode: true } : {}),
  };
}

export const noSuchFunction = (name: string): string => `no such function: ${name}`;

type ToolCall = Omit<Extract<ThinkerEvent, { type: "tool" }>, "type" | "answer">;

export const chatTools = (tools: readonly CallTool[]): ChatToolDefinition[] =>
  tools.map(({ name, description, parameters }) => ({ type: "function", function: { name, description, parameters } }));

export function answerOf(call: ToolCall, on: (event: ThinkerEvent) => void, signal: AbortSignal): Promise<string> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(TALKED_OVER);
    signal.addEventListener("abort", () => resolve(TALKED_OVER), { once: true });
    on({ type: "tool", ...call, answer: resolve });
  });
}

export function callToolsMcp(tools: readonly CallTool[], run: (call: ToolCall) => Promise<string>): McpAnswer {
  return async ({ id, method, params }) => {
    if (id === undefined) return undefined;
    const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
    const asked = isRecord(params) ? params : {};
    if (method === "initialize") {
      return ok({ protocolVersion: asked.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: CALL_SERVER, version: "1" } });
    }
    if (method === "ping") return ok({});
    if (method === "tools/list") return ok({ tools: tools.map(({ name, description, parameters }) => ({ name, description, inputSchema: parameters })) });
    if (method === "tools/call") {
      const tool = tools.find(({ name }) => name === asked.name);
      if (!tool) return { jsonrpc: "2.0", id, error: { code: -32602, message: noSuchFunction(String(asked.name)) } };
      return ok({ content: [{ type: "text", text: await run({ id: randomUUID(), name: tool.name, args: asked.arguments ?? {} }) }] });
    }
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${String(method)}` } };
  };
}

function orAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

export function lineOf(answer: ThinkerLine["reply"], end: () => Promise<void>): ThinkerLine {
  const life = new AbortController();
  const unheard: string[] = [];
  let last: Promise<void> = Promise.resolve();
  return {
    reply(said, on, signal) {
      const either = AbortSignal.any([signal, life.signal]);
      const work = last.then(() => {
        unheard.push(said);
        either.throwIfAborted();
        const words = unheard.splice(0).join("\n");
        return answer(words, (event) => { if (!either.aborted) on(event); }, either).catch((error: unknown) => {
          if (error instanceof NotHeard) unheard.unshift(words);
          throw error;
        });
      });
      last = work.catch(() => {});
      return orAborted(work, either);
    },
    close() {
      life.abort(new Error("The call ended."));
      return end();
    },
  };
}
