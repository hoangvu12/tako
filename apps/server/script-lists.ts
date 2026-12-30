import { randomUUID } from "node:crypto";

import { SCRIPT_LIST_CARD } from "../../packages/shared/ask-first.ts";
import { scriptListButtons, scriptListQuestion, type ScriptListItem, type ScriptListKey, type ScriptWords } from "../../packages/shared/script-list.ts";
import type { ConnectorCall } from "../../packages/shared/outbound.ts";
import type { Attachment } from "./email/attachments.ts";
import type { CardEmail } from "./email/cards.ts";
import type { HeldAction } from "./host/tako-actions.ts";
import { oneLine } from "./host/text-clip.ts";
import { buildNotification, type Notification } from "./notify.ts";
import { conversationLanguage, serverLine } from "./server-lines.ts";
import type { BotRecord } from "./store.ts";
import { WaitingCards, type WaitingCard, type WaitingCardsDeps } from "./waiting-cards.ts";

interface HeldAppCall extends ScriptListItem { call: ConnectorCall; files: Attachment[] }
export interface HeldSend extends HeldAppCall { kind: "send"; mail?: Pick<CardEmail, "review" | "ownMailbox" | "inReplyToId"> }
export interface HeldChange extends HeldAppCall { kind: "change" }
export interface HeldMail extends ScriptListItem { kind: "mail"; frame: unknown }
export type HeldStep = HeldAction | HeldSend | HeldChange | HeldMail;
export type HeldCall = HeldStep & { stepKey: string };
export type HeldOutcome = { state: "done"; error?: string } | { state: "failed"; error: string } | { state: "unknown" };

interface ScriptList extends WaitingCard {
  calls: HeldCall[];
  items: ScriptListItem[];
  state: "waiting" | "running" | "settled";
}

export interface ScriptListsDeps extends WaitingCardsDeps {
  run(by: { bot: { id: string; name: string }; threadId: string }, call: HeldCall): Promise<HeldOutcome>;
  notify(notification: Notification | null): void;
}

const NEWS_TURN = "News about the list from your script.";
const NEWS_CHARS = 160;
const NEWS_LINES = 30;
const SHOW_PROGRESS_MS = 400;
const NOTHING_CONFIRMED = "nothing confirmed whether it happened. Check before you try it again.";
const TAKO_RESTARTED = "Tako restarted before it got to this one, so it was not done.";

const lineOf = ({ title, text }: ScriptListItem) => oneLine(`${title}: ${text}`, NEWS_CHARS);
const listed = (lines: readonly string[]) => [...lines.slice(0, NEWS_LINES), ...(lines.length > NEWS_LINES ? [`and ${lines.length - NEWS_LINES} more`] : [])].join("\n");
const wentAsAsked = ({ state, error }: ScriptListItem) => state === "done" && !error;
const itemOf = ({ what, title, text, name, names, bot, email, app }: HeldCall): ScriptListItem =>
  ({ what, title, text, ...(name ? { name } : {}), ...(names ? { names } : {}), ...(bot ? { bot } : {}), ...(email ? { email } : {}), ...(app ? { app } : {}) });

function outcomeInWords(item: ScriptListItem): string {
  if (item.state === "done") return item.error ? `done, but ${item.error}` : "done";
  return item.state === "failed" ? `not done: ${item.error}` : NOTHING_CONFIRMED;
}

const saidYes = (items: readonly ScriptListItem[]) =>
  `The person said yes to the list from your script. Done: ${items.filter(wentAsAsked).length} of ${items.length}.${items.every(wentAsAsked) ? "" : ` The rest:\n${listed(items.flatMap((item, index) => (wentAsAsked(item) ? [] : [`${index + 1}. ${lineOf(item)} -> ${outcomeInWords(item)}`])))}`}\nDo not do any of it again. Go on with anything that waited for it; if nothing did, send nothing.`;
const saidNo = (items: readonly ScriptListItem[]) =>
  `The person said no to the list from your script, so none of it was done:\n${listed(items.map((item, index) => `${index + 1}. ${lineOf(item)}`))}\nDo not ask again or do it another way, unless they bring it up.`;

export function createScriptLists(deps: ScriptListsDeps) {
  const { store } = deps;
  const lists = new WaitingCards<ScriptList>(deps, { file: "script-lists.json", newsTurn: NEWS_TURN, newsHeading: "Tako script list update" });

  const withState = (list: ScriptList, index: number, state: Pick<ScriptListItem, "state" | "error">): ScriptList =>
    ({ ...list, items: list.items.map((item, at) => (at === index ? { ...item, ...state } : item)) });

  function settleRun(list: ScriptList): void {
    lists.settle({ ...list, state: "settled", news: { text: saidYes(list.items), wakes: true } }, { scriptList: { items: list.items } });
  }

  async function runAll(approved: ScriptList, bot: { id: string; name: string }): Promise<void> {
    let list = approved, nextShow: ReturnType<typeof setTimeout> | undefined;
    const showSoon = () => {
      nextShow ??= setTimeout(() => {
        nextShow = undefined;
        lists.patchCard(list, { scriptList: { items: list.items } });
      }, SHOW_PROGRESS_MS);
    };
    for (const [index, call] of approved.calls.entries()) {
      list = withState(list, index, { state: "running" });
      if (lists.get(list.requestId)) lists.save(list);
      showSoon();
      list = withState(list, index, await deps.run({ bot, threadId: list.threadId }, call).catch(() => ({ state: "unknown" as const })));
      showSoon();
    }
    clearTimeout(nextShow);
    settleRun(list);
  }

  return {
    show({ bot, threadId, calls, script }: { bot: Pick<BotRecord, "id" | "name" | "color" | "avatarUrl" | "notifications">; threadId: string; calls: HeldCall[]; script: ScriptWords }): string {
      const requestId = randomUUID(), items = calls.map(itemOf), language = conversationLanguage(threadId);
      const say = (key: ScriptListKey, params?: Record<string, string | number>) => serverLine(language, key, params);
      const title = scriptListQuestion(items, say), [key, ...alsoAbout] = new Set(calls.map(({ stepKey }) => stepKey));
      const subtitle = calls.length === 1 ? items[0]!.text : items.map((item, index) => `${index + 1}. ${item.title}\n${item.text}`).join("\n\n");
      lists.show(threadId, { title, subtitle, options: scriptListButtons(items, say), waits: true, requestId, tool: SCRIPT_LIST_CARD, scriptList: { items }, script, send: { key: key!, alsoAbout } },
        (messageId) => ({ requestId, botId: bot.id, threadId, messageId, calls, items, state: "waiting" }));
      deps.notify(buildNotification("approval", bot, threadId, `${title}\n${subtitle}`, { avatarUrl: bot.avatarUrl }));
      return `${calls.length === 1 ? "1 queued call waits" : `${calls.length} queued calls wait`} for the person on one card in this chat, and nothing of ${calls.length === 1 ? "it" : "them"} is done yet. That can take hours. Do not make the calls again. Go on with other work, or end your turn: you hear in this chat, once, what the person decided and what became of each.`;
    },

    answer({ threadId, requestId, behavior }: { threadId: string; requestId: string; behavior: "allow" | "deny" | "answer" }): { status: number; body: Record<string, unknown> } | null {
      const card = store.messagesFor(threadId).find((message) => message.card?.requestId === requestId)?.card;
      if (!card?.scriptList) return null;
      const list = lists.get(requestId), bot = list && store.bot(list.botId);
      if (!bot || list.state !== "waiting") return lists.alreadySettled(threadId, requestId);
      if (behavior === "answer") return { status: 400, body: { error: "Answer this list with yes or no." } };
      if (behavior === "deny") {
        lists.settle({ ...list, state: "settled", news: { text: saidNo(list.items), wakes: false } }, { answered: "deny", ...(card.send ? { send: { ...card.send, declined: true } } : {}) });
        return { status: 200, body: { ok: true, outcome: "rejected" } };
      }
      const running: ScriptList = { ...list, state: "running" };
      lists.save(running);
      lists.patchCard(running, { answered: "allow" });
      void runAll(running, { id: bot.id, name: bot.name }).catch((error) => console.error("Script list: what became of it could not be saved:", error));
      return { status: 200, body: { ok: true, outcome: "allowed-once" } };
    },

    takeNews: (threadId: string): string => lists.takeNews(threadId),
    onTurnEnd: (threadId: string, ok: boolean): void => lists.onTurnEnd(threadId, ok),

    start(): void {
      for (const list of lists.all().filter(({ state }) => state === "running")) {
        settleRun({ ...list, items: list.items.map((item): ScriptListItem => (item.state === "running" ? { ...item, state: "unknown" } : item.state ? item : { ...item, state: "failed", error: TAKO_RESTARTED })) });
      }
      lists.startNewsTurns();
    },
  };
}
