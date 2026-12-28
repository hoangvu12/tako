import type { StoreChange } from "../store.ts";
import { spokenHangUp } from "./opening.ts";
import { isSmallTalk } from "./small-talk.ts";

const SETTLE_MS = 400;
const LAST_LINES = 6;

export interface EndedCall {
  botId: string;
  threadId: string;
  saidSinceTask: readonly string[];
  unheardResults: readonly string[];
}

export interface AfterCallDeps {
  store: { onChange(listener: (change: StoreChange) => void): () => void };
  busy(botId: string, threadId: string): boolean;
  start(botId: string, threadId: string, note: string): Promise<unknown>;
  log(line: string): void;
}

const asksForNothing = (said: string): boolean => spokenHangUp(said) || isSmallTalk(said, "");

export function callEndedNote({ saidSinceTask, unheardResults, answeredSince = false }: Pick<EndedCall, "saidSinceTask" | "unheardResults"> & { answeredSince?: boolean }): string {
  const [last, ...earlier] = saidSinceTask.slice(-LAST_LINES).reverse();
  return [
    "[Tako app: the voice call with the user has ended. Nothing you send to \"call\" is heard any more.",
    ...(last ? [`After the last job from the call the user also said, as it was heard: "${last}"`] : []),
    ...(earlier.length ? [`Before that, newest first: ${earlier.map((line) => `"${line}"`).join(", ")}`] : []),
    ...(unheardResults.length && !answeredSince ? [`You gave these results on the call, but the user did not hear them to the end, so give them in your message: ${unheardResults.map((result) => `"${result}"`).join(", ")}`] : []),
    `${answeredSince
      ? "Your answer to the work of the call is already in the chat: do not give or sum it up again. Write one short message only when these last words ask for something that answer leaves out."
      : "Write one short message in the chat only when something is owed: work from the call is still going, a follow-up was promised, or you gave a result on the call. Cover all of it in that one message."} When nothing is owed, send nothing: call send_message with end_turn true and no text.]`,
  ].join("\n");
}

export function createAfterCall({ store, busy, start, log }: AfterCallDeps) {
  const waiting = new Map<string, EndedCall & { answeredSince?: true }>();
  const wakeSoon = (threadId: string) => {
    setTimeout(() => {
      const ended = waiting.get(threadId);
      if (!ended || busy(ended.botId, threadId)) return;
      waiting.delete(threadId);
      if (ended.answeredSince && ended.saidSinceTask.every(asksForNothing)) return;
      start(ended.botId, threadId, callEndedNote(ended)).catch((error) => log(`[call] could not tell the bot that the call ended: ${String(error)}`));
    }, SETTLE_MS).unref();
  };
  store.onChange((change) => {
    if ((change.type === "message" || change.type === "message.patch") && change.message.role === "bot" && change.message.turnTerminal && change.message.via !== "call") {
      const ended = waiting.get(change.threadId);
      if (ended) ended.answeredSince = true;
    }
    if (change.type !== "bot") return;
    for (const { botId, threadId } of waiting.values()) if (botId === change.botId) wakeSoon(threadId);
  });
  return {
    ended(call: EndedCall): void {
      waiting.set(call.threadId, call);
      wakeSoon(call.threadId);
    },
  };
}
