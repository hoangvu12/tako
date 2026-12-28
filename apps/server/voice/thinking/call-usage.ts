import type { ProviderInstance, TextGenerationUsage } from "../../contracts.ts";
import type { UsageRow } from "../../usage-ledger.ts";

export interface CallUsage {
  callId: string;
  bot: { id: string; name: string };
  engine: Pick<ProviderInstance, "instanceId" | "driverKind">;
  book: (row: Omit<UsageRow, "at" | "costSource">, tokensReported: boolean) => void;
}

export function callUsage({ callId, bot, engine, book }: CallUsage): (usage: TextGenerationUsage) => void {
  const startedAt = new Date().toISOString();
  return ({ model, input, output, cachedInput, costUsd }) => book({
    botId: bot.id,
    botName: bot.name,
    threadId: `call-${callId}`,
    turnId: callId,
    instanceId: engine.instanceId,
    driverKind: engine.driverKind,
    model,
    input: input ?? 0,
    output: output ?? 0,
    ...(cachedInput === undefined ? {} : { cachedInput }),
    costUsd: costUsd ?? null,
    trigger: { kind: "call" },
    startedAt,
  }, input !== undefined && output !== undefined);
}
