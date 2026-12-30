import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { WireBot } from "../../packages/shared/wire.ts";

type OldState = "answered" | "answered, not read yet" | "not begun" | "begun";
interface OldRequest { asks: string; state: OldState; answer?: string }

const AN_HOUR_MS = 3_600_000;
const LINE_STATES = { "answered": "replied", "answered, not read yet": "replied", "not begun": "waiting", "begun": "working" } as const;
const JOB_STATES = { "answered": "completed", "answered, not read yet": "completed", "not begun": "queued", "begun": "running" } as const;

export class OldChatBetweenBots {
  readonly threadId = "old-chat";
  readonly at = Date.now() - AN_HOUR_MS;
  readonly #dataDir: string;

  constructor(dataDir: string) {
    this.#dataDir = dataDir;
  }

  isLeftBy(first: WireBot, second: WireBot, requests: readonly OldRequest[]): void {
    this.#stands(first, second);
    this.#holds(first, second, requests);
    this.#hasJobs(first, second, requests);
  }

  #stands(first: WireBot, second: WireBot): void {
    const { at, threadId } = this, file = join(this.#dataDir, "bots.json");
    const saved = JSON.parse(readFileSync(file, "utf8")) as { id: string; tasks: object[] }[];
    saved.find(({ id }) => id === second.id)!.tasks.push({
      threadId, title: `@${first.name}`, createdAt: at, updatedAt: at, resumeCursors: {}, unread: true, activity: "idle", busy: false,
      openedBy: { botId: first.id, name: first.name, kind: "pair", at },
    });
    writeFileSync(file, JSON.stringify(saved));
  }

  #holds(first: WireBot, second: WireBot, requests: readonly OldRequest[]): void {
    const store = new DatabaseSync(join(this.#dataDir, "messages.db"));
    const saves = store.prepare("INSERT INTO messages (thread_id, id, at, role, kind, text, json) VALUES (?, ?, ?, ?, ?, ?, ?)");
    const row = (threadId: string, id: string, role: "user" | "bot", kind: "text" | "activity", text: string | null, more: object) =>
      saves.run(threadId, id, this.at, role, kind, text, JSON.stringify({ id, at: this.at, role, kind, ...(text === null ? {} : { text }), ...more }));
    for (const { asks, state, answer } of requests) {
      row(this.threadId, `asked: ${asks}`, "user", "text", asks, { sendId: asks, peerAsk: { botId: first.id, name: first.name }, jobPart: { id: asks, part: "request" } });
      if (answer) row(this.threadId, `told: ${asks}`, "bot", "text", answer, { turnTerminal: true, jobPart: { id: asks, part: "answer" } });
      row(first.threadId, `line: ${asks}`, "bot", "activity", null, { botJob: { id: asks, side: "asked", peer: { botId: second.id, name: second.name }, title: asks, state: LINE_STATES[state] } });
    }
    store.close();
  }

  #hasJobs(first: WireBot, second: WireBot, requests: readonly OldRequest[]): void {
    const { at, threadId } = this, asking = "the first bot's own turn", requester = { kind: "bot_turn", botId: first.id, threadId: first.threadId };
    const store = new DatabaseSync(join(this.#dataDir, "runtime.db"));
    const saves = store.prepare("INSERT INTO assignments (id, root_id, parent_id, status, requester_thread_id, assignee_bot_id, assignee_thread_id, created_at, finished_at, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const job = (id: string, parentId: string | null, status: string, bot: WireBot, worksIn: string, more: { finishedAt?: number; [field: string]: unknown }) =>
      saves.run(id, asking, parentId, status, first.threadId, bot.id, worksIn, at, more.finishedAt ?? null, JSON.stringify({
        id, rootId: asking, ...(parentId ? { parentId } : {}), depth: parentId ? 1 : 0, status, requester, assignee: { botId: bot.id, destination: { kind: "standing_thread", threadId: worksIn } },
        origin: { kind: "outside", source: "chat", ref: first.threadId }, mode: "work", reply: "resume", level: "supervised", executions: 1, restarts: 0, createdAt: at, startedAt: at, lastActivityAt: at, result: "", version: 1, ...more,
      }));
    job(asking, null, "waiting", first, first.threadId, { brief: "The person's request" });
    for (const { asks, state, answer } of requests) {
      job(asks, asking, JOB_STATES[state], second, threadId, {
        brief: asks, title: asks, ...(answer ? { result: answer, finishedAt: at, reportedAt: at } : {}), ...(state === "answered" ? { deliveredAt: at } : {}), ...(state === "not begun" ? { executions: 0, startedAt: undefined } : {}),
      });
    }
    store.close();
  }
}
