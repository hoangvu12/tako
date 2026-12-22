import { openedOnItself } from "../host/thread-results.ts";
import type { Message, Store } from "../store.ts";

const CHECK_EVERY_MS = 250;

interface Place { chat: string; askedIn: string | undefined }

export type JobEnd = "done" | "stopped";

export interface DesignJob extends Place {
  botId: string;
  drawing: Set<string>;
  endsAs: JobEnd;
}

export interface DesignJobsDeps {
  store: Pick<Store, "bot" | "botByThread" | "tasks" | "taskByThread" | "activePath">;
  busy(botId: string, threadId: string): boolean;
  hasWorkLeft(botId: string, threadId: string): boolean;
  ended(job: DesignJob): void;
}

const keyOf = ({ chat, askedIn }: Place) => `${chat} ${askedIn ?? ""}`;
const asks = (message: Message) => message.role === "user";
const fromPerson = (message: Message | undefined) => message !== undefined && asks(message) && !message.peerAsk;

export class DesignJobs {
  readonly #deps: DesignJobsDeps;
  readonly #open = new Map<string, DesignJob>();
  #checking = false;

  constructor(deps: DesignJobsDeps) {
    this.#deps = deps;
  }

  openedOrNew(botId: string, threadId: string): DesignJob {
    const place = this.#placeOf(botId, threadId);
    const job = this.#open.get(keyOf(place)) ?? { ...place, botId, drawing: new Set(), endsAs: "done" };
    this.#open.set(keyOf(place), job);
    if (this.#deps.busy(botId, threadId)) job.drawing.add(threadId);
    this.#checkSoon();
    return job;
  }

  turnEnded(threadId: string, how: JobEnd): void {
    const bot = this.#open.size ? this.#deps.store.botByThread(threadId) : null;
    if (!bot) return;
    const its = this.#open.get(keyOf(this.#placeOf(bot.id, threadId)));
    for (const job of this.#open.values()) if (job.drawing.delete(threadId) || job === its) job.endsAs = how;
  }

  #lastAskedIn(threadId: string, until = Infinity): string | undefined {
    return this.#deps.store.activePath(threadId).findLast((message) => fromPerson(message) && message.at <= until)?.id;
  }

  #placeOf(botId: string, threadId: string): Place {
    const { store } = this.#deps;
    const line: Place[] = [];
    let openedAt = Infinity;
    for (let chat: string | undefined = threadId; chat;) {
      line.push({ chat, askedIn: this.#lastAskedIn(chat, openedAt) });
      const task = store.taskByThread(botId, chat);
      const opener = task && openedOnItself(store.bot(botId)!, task);
      if (task?.openedBy) openedAt = task.openedBy.at;
      chat = opener && store.taskByThread(botId, opener) ? opener : undefined;
    }
    const open = line.find((place) => this.#open.has(keyOf(place)));
    if (open) return open;
    const { chat } = line.find((place) => fromPerson(store.activePath(place.chat).findLast(asks))) ?? line.at(-1)!;
    return { chat, askedIn: this.#lastAskedIn(chat) };
  }

  #checkSoon(): void {
    if (this.#checking) return;
    this.#checking = true;
    setTimeout(() => {
      this.#checking = false;
      for (const job of this.#open.values()) this.#check(job);
      if (this.#open.size) this.#checkSoon();
    }, CHECK_EVERY_MS).unref();
  }

  #check(job: DesignJob): void {
    const { store, busy, hasWorkLeft, ended } = this.#deps;
    for (const threadId of job.drawing) {
      if (busy(job.botId, threadId)) continue;
      job.drawing.delete(threadId);
      job.endsAs = "stopped";
    }
    const key = keyOf(job);
    if (store.tasks(job.botId).some(({ threadId }) => hasWorkLeft(job.botId, threadId) && keyOf(this.#placeOf(job.botId, threadId)) === key)) return;
    this.#open.delete(key);
    ended(job);
  }
}
