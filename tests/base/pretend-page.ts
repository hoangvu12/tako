import type { WireBot, WireMessage } from "../../packages/shared/wire.ts";
import { eventsOn } from "./live-connection.ts";
import type { Person } from "./person.ts";
import { withinTimeLeft } from "./time-left.ts";

interface Chat { messages: Map<string, WireMessage>; newest: string | null }
interface Sent { bot: WireBot; text: string; sendId: string; followUp?: "queue" }
type News =
  | { kind: "hello"; cursor: string; resumed: boolean }
  | { kind: "message" | "message.patch"; threadId: string; message: WireMessage }
  | { kind: "thread"; threadId: string; activeLeafId: string }
  | { kind: "runtime"; event: { type: string; threadId: string; turnId?: string; streamKind?: string; delta?: string } }
  | { kind: "bot"; bot: WireBot }
  | { kind: "other" };

export class PretendPage {
  readonly #address: string;
  readonly #person: Person;
  readonly #bots = new Map<string, WireBot>();
  readonly #chats = new Map<string, Chat>();
  readonly #beingWritten = new Map<string, string>();
  readonly #turns = new Map<string, string>();
  readonly #notSentYet: Sent[] = [];
  #sending = Promise.resolve();
  #line = new AbortController();
  #readUpTo: string | undefined;

  constructor(address: string, person: Person) {
    this.#address = address;
    this.#person = person;
  }

  async isOnline(): Promise<void> {
    this.#line = new AbortController();
    const response = await fetch(`${this.#address}/api/events`, {
      headers: { accept: "text/event-stream", ...(this.#readUpTo ? { "last-event-id": this.#readUpTo } : {}) },
      signal: this.#line.signal,
    });
    const hello = Promise.withResolvers<void>();
    void this.#reads(response.body!.pipeThrough(new TextDecoderStream()), hello.resolve).catch(() => {});
    await withinTimeLeft("the pretend page is online", hello.promise);
    await this.#sendsWhatWaits();
  }

  isOffline(): void {
    this.#line.abort();
  }

  shows(bot: WireBot): WireMessage[] {
    const { messages, newest } = this.#chats.get(bot.threadId) ?? { messages: new Map<string, WireMessage>(), newest: null };
    return pathTo(newest, messages);
  }

  knows(bot: WireBot): WireBot {
    return this.#bots.get(bot.id)!;
  }

  showsBeingWritten(bot: WireBot): string {
    return this.#beingWritten.get(bot.threadId) ?? "";
  }

  turnOf(bot: WireBot): string {
    return this.#turns.get(bot.threadId)!;
  }

  async pressesStop(bot: WireBot, turnId = this.turnOf(bot)): Promise<void> {
    const said = this.showsBeingWritten(bot);
    await this.#person.asks("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId, turnId, ...(said ? { said } : {}) });
  }

  async sends(bot: WireBot, text: string, sendId: string, followUp?: "queue"): Promise<void> {
    this.#notSentYet.push({ bot, text, sendId, ...(followUp ? { followUp } : {}) });
    if (!this.#line.signal.aborted) await this.#sendsWhatWaits();
  }

  async #sendsWhatWaits(): Promise<void> {
    this.#sending = this.#sending.then(async () => {
      while (this.#notSentYet[0]) {
        const { bot, ...message } = this.#notSentYet[0];
        const tookIt = await this.#person.asks("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, ...message }).then(() => true, (error: Error) => {
          const theLineWasCut = error instanceof TypeError;
          if (theLineWasCut) return false;
          throw error;
        });
        if (!tookIt) return;
        this.#notSentYet.shift();
      }
    });
    await this.#sending;
  }

  async #reads(pieces: ReadableStream<string>, isThere: () => void): Promise<void> {
    for await (const events of eventsOn(pieces)) {
      for (const { id, data } of events) {
        await this.#takesIn(JSON.parse(data) as News);
        if (id) this.#readUpTo = id;
      }
      isThere();
    }
  }

  async #takesIn(news: News): Promise<void> {
    if (news.kind === "hello") {
      if (news.resumed) return;
      this.#readUpTo = news.cursor;
      const { bots } = await this.#person.asks<{ bots: WireBot[] }>("GET", "/api/bots");
      for (const bot of bots) {
        const { threadId } = bot;
        this.#bots.set(bot.id, bot);
        const { messages, activeLeafId } = await this.#person.wholeChat(threadId);
        this.#chats.set(threadId, { messages: new Map(messages.map((message) => [message.id, message])), newest: activeLeafId });
      }
    } else if (news.kind === "message" || news.kind === "message.patch") {
      const chat = this.#chats.get(news.threadId) ?? { messages: new Map<string, WireMessage>(), newest: null };
      this.#chats.set(news.threadId, chat);
      if (news.kind === "message" && !chat.messages.has(news.message.id)) chat.newest = news.message.id;
      chat.messages.set(news.message.id, news.message);
      if (news.message.role === "bot") this.#beingWritten.delete(news.threadId);
    } else if (news.kind === "runtime" && news.event.type === "turn.started") {
      this.#turns.set(news.event.threadId, news.event.turnId!);
    } else if (news.kind === "runtime" && news.event.type === "content.delta" && news.event.streamKind === "assistant_text") {
      const { threadId, delta } = news.event;
      this.#beingWritten.set(threadId, (this.#beingWritten.get(threadId) ?? "") + delta);
    } else if (news.kind === "bot") {
      this.#bots.set(news.bot.id, news.bot);
    } else if (news.kind === "thread") {
      this.#chats.get(news.threadId)!.newest = news.activeLeafId;
    }
  }
}

export function pathTo(newest: string | null, messages: ReadonlyMap<string, WireMessage>): WireMessage[] {
  const path: WireMessage[] = [];
  for (let message = newest ? messages.get(newest) : undefined; message; message = message.parentId ? messages.get(message.parentId) : undefined) path.unshift(message);
  return path;
}
