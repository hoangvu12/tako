import { openedOnItself } from "../host/thread-results.ts";
import type { Message, Store } from "../store.ts";
import type { HelpersElsewhere, Opener, StartedHelper } from "./helpers-elsewhere.ts";

const CHECK_EVERY_MS = 250;
const ASK_HELPERS_EVERY_MS = 2_000;

interface Place { botId: string; chat: string; askedIn: string | undefined }

export type JobEnd = "done" | "stopped";

export interface DesignJob extends Place {
  openedAt: number;
  drawing: Set<string>;
  endsAs: JobEnd;
  over(): void;
}

export interface DesignJobsDeps {
  store: Pick<Store, "bot" | "botByThread" | "tasks" | "taskByThread" | "activePath">;
  helpers: Pick<HelpersElsewhere, "started" | "startedBy" | "openedFrom" | "reportedSince" | "working">;
  busy(botId: string, threadId: string): boolean;
  hasWorkLeft(botId: string, threadId: string): boolean;
  during(botId: string, work: () => Promise<void>): Promise<void>;
  ended(job: DesignJob): void;
}

const keyOf = ({ chat, askedIn }: Place) => `${chat} ${askedIn ?? ""}`;
const asks = (message: Message) => message.role === "user";
const fromPerson = (message: Message | undefined) => message !== undefined && asks(message) && !message.peerAsk;

export class DesignJobs {
  readonly #deps: DesignJobsDeps;
  readonly #open = new Map<string, DesignJob>();
  readonly #askedHelpers = new WeakSet<DesignJob>();
  #checking = false;

  constructor(deps: DesignJobsDeps) {
    this.#deps = deps;
  }

  openedOrNew(botId: string, threadId: string): DesignJob {
    const place = this.#placeOf(botId, threadId);
    const job = this.#open.get(keyOf(place)) ?? this.#start(place);
    if (this.#deps.helpers.started(threadId) || this.#deps.busy(botId, threadId)) job.drawing.add(threadId);
    this.#checkSoon();
    return job;
  }

  turnEnded(threadId: string, how: JobEnd): void {
    const bot = this.#open.size ? this.#deps.store.botByThread(threadId) : null;
    if (!bot) return;
    const its = this.#open.get(keyOf(this.#placeOf(bot.id, threadId)));
    for (const job of this.#open.values()) if (job.drawing.delete(threadId) || job === its) job.endsAs = how;
  }

  #start(place: Place): DesignJob {
    let over!: () => void;
    const whole = new Promise<void>((resolve) => { over = resolve; });
    void this.#deps.during(place.botId, () => whole);
    const job: DesignJob = { ...place, openedAt: Date.now(), drawing: new Set(), endsAs: "done", over };
    this.#open.set(keyOf(place), job);
    return job;
  }

  #end(job: DesignJob): void {
    this.#open.delete(keyOf(job));
    try { this.#deps.ended(job); } catch (error) { console.warn(`designs: the cards in ${job.chat} weren't ended: ${(error as Error).message}`); }
    job.over();
  }

  #lastAskedIn(threadId: string, until = Infinity): string | undefined {
    return this.#deps.store.activePath(threadId).findLast((message) => fromPerson(message) && message.at <= until)?.id;
  }

  #openerOf(botId: string, threadId: string): Opener | undefined {
    const { store, helpers } = this.#deps;
    const elsewhere = helpers.openedFrom(threadId);
    if (elsewhere) return elsewhere;
    const task = store.taskByThread(botId, threadId);
    const opener = task && openedOnItself(store.bot(botId)!, task);
    return opener && store.taskByThread(botId, opener) ? { botId, threadId: opener, at: task.openedBy!.at } : undefined;
  }

  #placeOf(botId: string, threadId: string): Place {
    const { store, helpers } = this.#deps;
    const line: Place[] = [];
    for (let up: Opener | undefined = { botId, threadId, at: Infinity }; up; up = this.#openerOf(up.botId, up.threadId)) {
      if (!helpers.started(up.threadId)) line.push({ botId: up.botId, chat: up.threadId, askedIn: this.#lastAskedIn(up.threadId, up.at) });
    }
    const open = line.find((place) => this.#open.has(keyOf(place)));
    if (open) return open;
    const place = line.find(({ chat }) => fromPerson(store.activePath(chat).findLast(asks))) ?? line.at(-1)!;
    return { ...place, askedIn: this.#lastAskedIn(place.chat) };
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

  #isIn(job: DesignJob, threadId: string): boolean {
    return keyOf(this.#placeOf(job.botId, threadId)) === keyOf(job);
  }

  #hasWorkHere(job: DesignJob): boolean {
    const { store, hasWorkLeft } = this.#deps;
    return store.tasks(job.botId).some(({ threadId }) => hasWorkLeft(job.botId, threadId) && this.#isIn(job, threadId));
  }

  #check(job: DesignJob): void {
    const { busy, helpers } = this.#deps;
    for (const threadId of job.drawing) {
      if (helpers.started(threadId) || busy(job.botId, threadId)) continue;
      job.drawing.delete(threadId);
      job.endsAs = "stopped";
    }
    if (this.#askedHelpers.has(job) || this.#hasWorkHere(job)) return;
    const elsewhere = helpers.startedBy(job.botId);
    if (elsewhere.length) void this.#endUnlessHelped(job, elsewhere);
    else this.#end(job);
  }

  async #endUnlessHelped(job: DesignJob, elsewhere: readonly StartedHelper[]): Promise<void> {
    const { helpers } = this.#deps;
    this.#askedHelpers.add(job);
    const working = await helpers.working(elsewhere);
    setTimeout(() => this.#askedHelpers.delete(job), ASK_HELPERS_EVERY_MS).unref();
    if (this.#hasWorkHere(job) || [...working].some((threadId) => this.#isIn(job, threadId))) return;
    if ([...job.drawing].some((threadId) => !helpers.reportedSince(threadId, job.openedAt))) job.endsAs = "stopped";
    this.#end(job);
  }
}
