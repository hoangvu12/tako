import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { readFileIfPresent, writeFileAtomic } from "../../atomic.ts";
import { listChanged } from "../../list-changes.ts";
import { SPOT } from "../screen.ts";
import { plainName } from "../words.ts";

const TEXT = z.string();
const SHOWN = z.object({ text: TEXT, words: z.array(TEXT).optional() });
const SAVED_STEP = z.object({
  do: z.enum(["open", "press", "type", "choose", "key", "scroll", "wait", "read"]),
  name: TEXT.optional(), kind: TEXT.optional(), near: TEXT.optional(), text: TEXT.optional(), url: TEXT.optional(), seconds: z.number().optional(),
  look: z.object({ drawn: TEXT, isOnly: z.boolean(), beside: TEXT, spot: SPOT, x: z.number(), y: z.number() }).optional(),
  readAfter: z.object({ words: TEXT, hasSign: z.boolean(), hasCommas: z.boolean() }).optional(),
  wasOn: z.boolean().optional(), headed: z.literal(true).optional(), isSecret: z.literal(true).optional(),
  shown: z.array(SHOWN), question: TEXT.optional(),
});
const PLACE = z.object({ computerId: TEXT, computerName: TEXT, system: TEXT, wentThrough: z.number(), lastAt: z.number() });
const WAY = z.object({ system: TEXT, blanks: z.array(TEXT), steps: z.array(SAVED_STEP).min(1), places: z.array(PLACE) });
export const JOB = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,60}$/u), title: TEXT, window: TEXT.optional(), site: TEXT.optional(), siteName: TEXT.optional(), ways: z.array(WAY).min(1),
  learnedAt: z.number(), usedAt: z.number().optional(), firstTookMs: z.number(), lastTookMs: z.number().optional(), requests: z.array(TEXT),
  stoppedLastTime: z.object({ system: TEXT, step: z.number() }).optional(),
});
export type Shown = z.infer<typeof SHOWN>;
export type SavedStep = z.infer<typeof SAVED_STEP>;
export type Way = z.infer<typeof WAY>;
export type Job = z.infer<typeof JOB>;

export const ANY_SYSTEM = "website";
export const isReadyOn = ({ system, places }: Way, computerId: string): boolean => places.some((place) => place.wentThrough > 0 && (system === ANY_SYSTEM || place.computerId === computerId));

const slug = (title: string) => title.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/gu, "").replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 50).replace(/-+$/u, "");

export function createJobStore(botFolder: (botId: string) => string) {
  const folder = (botId: string) => join(botFolder(botId), "jobs"), file = (botId: string, id: string) => join(folder(botId), `${id}.json`);
  function read(botId: string, id: string): Job | null {
    const bytes = /^[a-z0-9-]{1,60}$/u.test(id) ? readFileIfPresent(file(botId, id)) : null;
    if (!bytes) return null;
    try { return JOB.parse(JSON.parse(bytes.toString("utf8"))); }
    catch (error) { console.error(`the saved job ${id} cannot be read`, error); return null; }
  }
  const list = (botId: string): Job[] => (existsSync(folder(botId)) ? readdirSync(folder(botId)) : []).filter((name) => name.endsWith(".json"))
    .flatMap((name) => read(botId, name.slice(0, -5)) ?? []).sort((one, other) => (other.usedAt ?? other.learnedAt) - (one.usedAt ?? one.learnedAt));
  const known = (botId: string, { title, site, window }: Pick<Job, "title" | "site" | "window">): Job | undefined =>
    list(botId).find((job) => plainName(job.title) === plainName(title) && job.site === site && plainName(job.window ?? "") === plainName(window ?? ""));
  function freeId(botId: string, title: string): string {
    const wanted = slug(title);
    return wanted && !existsSync(file(botId, wanted)) ? wanted : [wanted, randomBytes(4).toString("hex")].filter(Boolean).join("-");
  }
  function save(botId: string, job: Job): void {
    mkdirSync(folder(botId), { recursive: true, mode: 0o700 });
    writeFileAtomic(file(botId, job.id), JSON.stringify(job), { mode: 0o600 });
    listChanged("known-jobs");
  }
  return {
    list, read, known, freeId, save,
    takeIn(botId: string, jobs: readonly Job[]): void {
      for (const job of jobs) if (!known(botId, job)) save(botId, { ...job, id: freeId(botId, job.title) });
    },
    remove(botId: string, id: string): void {
      if (!read(botId, id)) return;
      rmSync(file(botId, id));
      listChanged("known-jobs");
    },
  };
}
export type JobStore = ReturnType<typeof createJobStore>;
