import { basename } from "node:path";

import type { LiveCallRecord, WireTask } from "../../../../packages/shared/wire.ts";
import { DATA_DIR } from "../../config.ts";
import { createRunningCommands } from "../../running-commands.ts";
import { createEngineCommands } from "../../drivers/engine-commands.ts";
import { redactSecretsInText } from "../../redact.ts";
import { Store, toWireTask, type BotRecord, type Message } from "../../store.ts";
import { botTasks } from "../../tracked-tasks.ts";
import { saveToolOutput, savedOutputText } from "../../tool-output.ts";
import { createCallWords } from "../call-words.ts";
import type { CallInProgress, LookUpReaders } from "./contract.ts";

export const NOW = new Date(2026, 4, 20, 15, 0).getTime();
export const MINUTE = 60_000;
export const DAY = 86_400_000;

export function lookUpScene() {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const callWords = createCallWords({ dataDir: DATA_DIR, scrub: redactSecretsInText });
  const bot = store.createBot({ name: "Pepper" });
  const call: CallInProgress = { botId: bot.id, threadId: bot.threadId, callId: "call-now", soFar: "No result has come back on this call yet." };
  const live = new Map<string, Partial<WireTask>>();
  const engine = createEngineCommands();
  const running = createRunningCommands({ jobs: { list: () => [], tail: () => null, stop: () => null }, engines: () => [engine], changed: () => {} });
  let steps = 0;
  const readers: LookUpReaders = {
    visibleThreads: ({ botId }) => (store.bot(botId)?.tasks ?? []).map((task) => ({ ...toWireTask(task, bot.modelSelection), commands: running.of(task.threadId), ...live.get(task.threadId) })),
    visibleTasks: ({ botId }) => botTasks(botId),
    isAllHere: () => true,
    path: (threadId) => store.activePath(threadId),
    callWords,
    commandOutput: running.output,
    savedOutput: savedOutputText,
    pullRequest: async () => ({ pull: null }),
    now: () => NOW,
  };
  return {
    store, bot, call, readers, engine,
    step: (threadId: string, tool: Omit<NonNullable<Message["tool"]>, "itemId">, at: number) =>
      store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { ...tool, itemId: `step-${steps++}` }, at }).id,
    saveOutput: (threadId: string, text: string) => {
      const { path, bytes, lines, truncated } = saveToolOutput({ botId: bot.id, threadId }, text, { pathOnly: true }).saved!;
      return { file: basename(path), bytes, lines, cut: truncated };
    },
    setLive: (threadId: string, state: Partial<WireTask>) => { live.set(threadId, state); },
    openChat: (title: string, of: BotRecord = bot) => store.createTask(of.id, title, false)!.threadId,
    say: (threadId: string, role: "user" | "bot", text: string, at: number) => store.appendMessage(threadId, { role, kind: "text", text, at }).id,
    holdCall(threadId: string, callId: string, turns: ReadonlyArray<["person" | "bot", string]>, at: number, of: BotRecord = bot) {
      turns.forEach(([who, text], index) => callWords.put({ threadId, callId }, { id: `turn-${index}`, who, text, at: at + index * 1_000 }));
      const record: LiveCallRecord = { callId, botId: of.id, client: "desktop", startedAt: at, endedAt: at + MINUTE, seconds: 60, endReason: "hung-up" };
      store.appendMessage(threadId, { role: "bot", kind: "call", text: "Call", call: record, at: at + MINUTE });
    },
  };
}
