import { randomUUID } from "node:crypto";

import type { TextGenerationUsage } from "../../contracts.ts";
import type { ChatCompletion } from "../../drivers/chat-fallback.ts";
import type { Completion, OpenAIChatMessage } from "../../drivers/openai-chat.ts";
import { answerOf, chatTools, lineOf, noSuchFunction, type PickedModel } from "./call-tools.ts";
import type { Thinker, ThinkerEvent } from "./contract.ts";
import { warmUp } from "./warm-up.ts";

export interface ChatThinkerModel extends PickedModel {
  complete: ChatCompletion;
  used: (usage: TextGenerationUsage) => void;
}

const sum = (counts: number[]): number => counts.reduce((total, count) => total + count, 0);

const spoken = ({ text, toolCalls, protocolReasoning, protocolReasoningDetails }: Completion): OpenAIChatMessage => ({
  role: "assistant",
  content: text || null,
  ...(protocolReasoning ? { reasoning_content: protocolReasoning } : {}),
  ...(protocolReasoningDetails.length ? { reasoning_details: protocolReasoningDetails } : {}),
  ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
});

export function chatThinker({ complete, model, effort, used }: ChatThinkerModel): Thinker {
  return {
    async open({ instructions, tools }, opening) {
      const session = randomUUID();
      const offered = chatTools(tools);
      const messages: OpenAIChatMessage[] = [{ role: "system", content: instructions }];

      const round = async (on: (event: ThinkerEvent) => void, signal: AbortSignal, before: string): Promise<Completion> => {
        let heard = "";
        try {
          const completion = await complete({
            messages, model, signal, tools: offered, session, ...(effort ? { effort } : {}),
            onDelta: (delta, kind) => {
              if (!delta) return;
              if (kind !== "assistant_text") return on({ type: "working" });
              on({ type: "text", delta: heard ? delta : before + delta });
              heard += delta;
            },
          });
          if (!heard && completion.text) on({ type: "text", delta: before + completion.text });
          return completion;
        } catch (error) {
          if (heard) messages.push({ role: "assistant", content: heard });
          throw error;
        }
      };

      const isOffered = (name: string) => tools.some((tool) => tool.name === name);
      const line = lineOf(async (said, on, signal) => {
        const asked: OpenAIChatMessage = { role: "user", content: said };
        messages.push(asked);
        let before = "";
        const usage: NonNullable<Completion["usage"]>[] = [];
        try {
          for (;;) {
            const completion = await round(on, signal, before);
            if (completion.usage) usage.push(completion.usage);
            if (completion.text || completion.toolCalls.length) messages.push(spoken(completion));
            if (!completion.toolCalls.length) return;
            messages.push(...await Promise.all(completion.toolCalls.map(async ({ id, function: { name, arguments: args } }): Promise<OpenAIChatMessage> => ({
              role: "tool", tool_call_id: id, content: isOffered(name) ? await answerOf({ id, name, args }, on, signal) : noSuchFunction(name),
            }))));
            signal.throwIfAborted();
            if (completion.text) before = "\n";
          }
        } catch (error) {
          if (!signal.aborted && messages.at(-1) === asked) messages.pop();
          throw error;
        } finally {
          used({ model, ...(usage.length ? { input: sum(usage.map(({ input }) => input)), output: sum(usage.map(({ output }) => output)) } : {}) });
        }
      }, async () => {});
      const forgetWarmUp = () => messages.splice(1);
      await warmUp(line, opening);
      forgetWarmUp();
      return line;
    },
  };
}
