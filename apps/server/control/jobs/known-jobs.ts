import type { KnownJob, KnownJobRow, KnownJobStep } from "../../../../packages/shared/known-jobs.ts";
import { clean } from "../../records-block.ts";
import { blankOut, fillIn, named, withoutNumbers, wordsOf, type Filled } from "./blanks.ts";
import { ANY_SYSTEM, isReadyOn, type Job, type JobStore, type SavedStep, type Way } from "./job-store.ts";
import type { Recorder, ToLearn } from "./recorder.ts";
import { stepInWords, type JobRun } from "./run-job.ts";

export interface JobPlace { computerId: string; computerName: string; system: string }
export interface JobRequest { id: string; text: string }
export interface JobUse { name: string; fill: Filled; again?: boolean }

const MOST_REQUESTS = 50, MOST_LISTED = 30, TITLE_CHARS = 120;
const quoted = (text: string) => JSON.stringify(text);

const stepView = (step: SavedStep, blanks: readonly string[]): KnownJobStep => ({
  do: step.do, ...(step.kind ? { kind: step.kind } : {}), ...(step.name !== undefined ? { name: wordsOf(step.name, blanks) } : {}), ...(step.look ? { nameless: wordsOf(step.look.beside, blanks) } : {}),
  ...(step.near !== undefined ? { near: wordsOf(step.near, blanks) } : {}), ...(step.text !== undefined ? { text: wordsOf(step.text, blanks) } : {}),
  ...(step.readAfter ? { readAfter: wordsOf(step.readAfter.words, blanks) } : {}), ...(step.url !== undefined ? { address: wordsOf(step.url, blanks) } : {}),
});

const rowView = (job: Job): KnownJobRow => ({
  id: job.id, title: job.title, where: job.window ?? job.site ?? "", on: job.window === undefined ? "website" : "program",
  computers: [...new Set(job.ways.flatMap(({ places }) => places.map(({ computerName }) => computerName)))],
  isReadyForRoutines: job.ways.some((way) => way.places.some(({ computerId }) => isReadyOn(way, computerId))), learnedAt: job.learnedAt, ...(job.usedAt ? { usedAt: job.usedAt } : {}),
});

const jobView = (job: Job): KnownJob => ({
  ...rowView(job), changes: [...new Set(job.ways.flatMap(({ blanks }) => blanks))], firstTookMs: job.firstTookMs, ...(job.lastTookMs === undefined ? {} : { lastTookMs: job.lastTookMs }),
  ways: job.ways.map((way) => ({
    system: way.system, steps: way.steps.map((step) => stepView(step, way.blanks)),
    workedOn: way.places.map(({ computerId, computerName, wentThrough, lastAt }) => ({ computerId, computer: computerName, times: wentThrough + 1, lastAt, isReadyForRoutines: isReadyOn(way, computerId) })),
  })),
});

const isSameStep = (one: SavedStep, other: SavedStep) => ["do", "name", "kind", "near", "text", "url"].every((key) => one[key as keyof SavedStep] === other[key as keyof SavedStep]);
function onlyWhatShowedTwice(steps: readonly SavedStep[], before: readonly SavedStep[]): SavedStep[] {
  return steps.map((step, at) => {
    const same = before[at];
    if (!same || !isSameStep(step, same)) return step;
    const twice = step.shown.flatMap((one) => {
      const other = same.shown.find(({ text }) => withoutNumbers(text) === withoutNumbers(one.text));
      return other ? [{ ...one, text: other.text === one.text ? one.text : withoutNumbers(one.text) }] : [];
    });
    return { ...step, shown: twice.length ? twice : step.shown };
  });
}

const withRequest = (job: Job | undefined, { id }: JobRequest) => [...(job?.requests ?? []).filter((one) => one !== id), id].slice(-MOST_REQUESTS);

export function createKnownJobs(store: JobStore) {
  const systemOf = (place: JobPlace, window: string | undefined) => window === undefined ? ANY_SYSTEM : place.system;

  return {
    rows: (botId: string): KnownJobRow[] => store.list(botId).map(rowView),
    view: (botId: string, id: string): KnownJob | null => { const job = store.read(botId, id); return job && jobView(job); },
    remove: store.remove,

    promptList(botId: string): string {
      const jobs = store.list(botId);
      if (!jobs.length) return "";
      const lines = jobs.slice(0, MOST_LISTED).map((job) => {
        const blanks = [...new Set(job.ways.flatMap((way) => way.blanks))], places = [...new Set(job.ways.flatMap((way) => way.places.map(({ computerName }) => computerName)))];
        return `- ${job.id}: ${clean(job.title, TITLE_CHARS)} (${clean(job.window ?? job.site ?? "a website", TITLE_CHARS)}${job.window === undefined ? "" : `; worked on ${clean(places.join(", "), TITLE_CHARS)}`})${blanks.length ? `; fill: ${blanks.map((name) => clean(name, 60)).join(", ")}` : ""}`;
      });
      return `\n\nJobs you have done before and know the steps of. When the request is one of these, do it with control and job (its name, and fill for what changes), before any other step:\n${lines.join("\n")}${jobs.length > MOST_LISTED ? `\nand ${jobs.length - MOST_LISTED} more: list them with the action known-job.list` : ""}\n`;
    },

    learn(botId: string, { recorder, request, window, place, ...toLearn }: Omit<ToLearn, "request"> & { recorder: Recorder; request: JobRequest; window?: string; place: JobPlace }): { said: string; learned?: { id: string; title: string } } {
      const system = systemOf(place, window), result = recorder.learn({ ...toLearn, request: request.text }), { title, changes } = toLearn;
      if ("notSaved" in result) return { said: `The job was not saved: ${result.notSaved}.` };
      const { blanks, steps, startedAt, startsAt } = result, now = Date.now(), site = window === undefined ? URL.parse(startsAt.host)?.host ?? "" : undefined;
      const first: SavedStep[] = steps[0]!.do === "open" ? [] : [{ do: "open", ...(window === undefined ? { url: startsAt.address } : {}), shown: [] }];
      const generalTitle = clean(named(blankOut(title, blanks, changes), blanks), TITLE_CHARS), known = store.known(botId, { title: generalTitle, site, window }), before = known?.ways.find((way) => way.system === system);
      const way: Way = {
        system, blanks, steps: onlyWhatShowedTwice([...first, ...steps], before && before.blanks.join() === blanks.join() ? before.steps : []),
        places: [{ computerId: place.computerId, computerName: place.computerName, wentThrough: 0, lastAt: now }],
      };
      const job: Job = {
        learnedAt: now, firstTookMs: now - startedAt, ...known, id: known?.id ?? store.freeId(botId, generalTitle), title: generalTitle,
        ...(window === undefined ? { site } : { window }), ways: [...(known?.ways ?? []).filter((one) => one !== before), way], requests: withRequest(known, request),
      };
      store.save(botId, job);
      return {
        said: `Saved as the job ${quoted(job.id)}${blanks.length ? `; next time fill in ${blanks.map(quoted).join(", ")}` : ""}. It does this every time: ${way.steps.map((step) => stepInWords(step, (text) => named(text, blanks))).join("; ")}. If a step there does not belong to this job, or something in it was picked for this request only, give learn again, alone, with lists and changes put right.`,
        learned: { id: job.id, title: job.title },
      };
    },

    prepare(botId: string, { name, fill, again }: JobUse, request: JobRequest, hasPressed: (job: Job, name: string) => boolean, placeFor: (window?: string) => JobPlace): { refused: string } | { job: Job; way: Way; place: JobPlace; hasGoneThrough: boolean; begins(): void } {
      const job = store.read(botId, name);
      if (!job) return { refused: `there is no job ${quoted(name)}; you know: ${store.list(botId).map(({ id }) => id).join(", ") || "none"}` };
      if (job.requests.includes(request.id) && !again) return { refused: "this job was already done or started for this request, and doing it again could order or send twice. Look at what is there and finish with steps. Only when the person asked for it more than once, give again: true" };
      const place = placeFor(job.window), way = job.ways.find(({ system }) => system === systemOf(place, job.window));
      if (!way) return { refused: `it never ran on this kind of computer (${place.computerName}), and its steps are for another one. Work it out with steps, then give learn with the title ${quoted(job.title)}` };
      const empty = way.blanks.filter((blank) => !fill[blank]?.trim()), unknown = Object.keys(fill).filter((blank) => !way.blanks.includes(blank));
      if (empty.length || unknown.length) return { refused: [empty.length && `fill in ${empty.map(quoted).join(", ")}`, unknown.length && `it has nothing called ${unknown.map(quoted).join(", ")} to fill in; it has ${way.blanks.map(quoted).join(", ") || "nothing"}`].filter(Boolean).join("; ") };
      const pressed = way.steps.flatMap((step) => step.do === "press" && step.name ? [fillIn(step.name, way.blanks, fill)] : []).find((one) => hasPressed(job, one));
      if (pressed && !again) return { refused: `${quoted(pressed)} was already pressed for this request, and doing the job now could order or send twice. Look at what is there and finish with steps. Only when the person asked for it more than once, give again: true` };
      return { job, way, place, hasGoneThrough: isReadyOn(way, place.computerId), begins: () => { const kept = store.read(botId, job.id) ?? job; store.save(botId, { ...kept, requests: withRequest(kept, request) }); } };
    },

    wentThrough(botId: string, { job, way, place }: { job: Job; way: Way; place: JobPlace }, run: JobRun, tookMs: number): void {
      const kept = store.read(botId, job.id);
      if (!kept?.ways.some((one) => JSON.stringify(one) === JSON.stringify(way))) return;
      const now = Date.now(), before = way.places.find(({ computerId }) => computerId === place.computerId);
      const places = [...way.places.filter((one) => one !== before), { computerId: place.computerId, computerName: place.computerName, wentThrough: (before?.wentThrough ?? 0) + 1, lastAt: now }];
      store.save(botId, { ...kept, usedAt: now, lastTookMs: tookMs, ways: kept.ways.map((one) => one.system === way.system ? { ...way, steps: run.steps, places } : one) });
    },
  };
}
export type KnownJobs = ReturnType<typeof createKnownJobs>;
