import type { KnownJob, KnownJobSpot, KnownJobStep } from "../../../../packages/shared/known-jobs.ts";
import { systemName } from "../../computers/computer-page.ts";
import { clean } from "../../records-block.ts";
import { blankOut, fillIn, named, withoutNumbers, wordsOf, type Filled } from "./blanks.ts";
import { ANY_SYSTEM, isReadyOn, type Job, type JobStore, type SavedStep, type Way } from "./job-store.ts";
import type { Recorder, ToLearn } from "./recorder.ts";
import { stepInWords, type JobRun } from "./run-job.ts";
import { siteNameOf } from "./site-name.ts";

export interface JobPlace { computerId: string; computerName: string; system: string }
export interface JobRequest { id: string; text: string }
export interface JobUse { name: string; fill: Filled; again?: boolean }

const MOST_REQUESTS = 50, MOST_LISTED = 30, TITLE_CHARS = 120;
const quoted = (text: string) => JSON.stringify(text);

const spotView = ({ beside, spot: { at, rightOf, leftOf } }: NonNullable<SavedStep["look"]>, blanks: readonly string[]): KnownJobSpot => ({
  ...(at ? { at } : {}), ...(rightOf ? { rightOf: wordsOf(rightOf, blanks) } : {}), ...(leftOf ? { leftOf: wordsOf(leftOf, blanks) } : {}), ...(beside && !rightOf && !leftOf ? { inRow: wordsOf(beside, blanks) } : {}),
});
const stepView = (step: SavedStep, blanks: readonly string[]): KnownJobStep => ({
  do: step.do, ...(step.kind ? { kind: step.kind } : {}), ...(step.name !== undefined ? { name: wordsOf(step.name, blanks) } : {}), ...(step.look ? { nameless: spotView(step.look, blanks) } : {}),
  ...(step.near !== undefined ? { near: wordsOf(step.near, blanks) } : {}), ...(step.text !== undefined ? { text: wordsOf(step.text, blanks) } : {}),
  ...(step.readAfter ? { readAfter: wordsOf(step.readAfter.words, blanks) } : {}), ...(step.url !== undefined ? { address: wordsOf(step.url, blanks) } : {}),
});

const jobView = (job: Job): KnownJob => ({
  id: job.id, title: job.title, where: job.window ?? job.siteName ?? job.site ?? "", on: job.window === undefined ? "website" : "program",
  computers: [...new Set(job.ways.flatMap(({ places }) => places.map(({ computerName }) => computerName)))],
  isReadyForRoutines: job.ways.some((way) => way.places.some(({ computerId }) => isReadyOn(way, computerId))), learnedAt: job.learnedAt, ...(job.usedAt ? { usedAt: job.usedAt } : {}), ...(job.stoppedLastTime ? { stoppedLastTime: job.stoppedLastTime } : {}),
  changes: [...new Set(job.ways.flatMap(({ blanks }) => blanks))], firstTookMs: job.firstTookMs, ...(job.lastTookMs === undefined ? {} : { lastTookMs: job.lastTookMs }),
  ways: job.ways.map((way) => ({
    system: way.system, steps: way.steps.map((step) => stepView(step, way.blanks)),
    workedOn: way.places.toSorted((one, other) => other.lastAt - one.lastAt).map(({ computerId, computerName, system, wentThrough, lastAt }) => ({ computerId, computer: computerName, system, times: wentThrough + 1, lastAt, isReadyForRoutines: isReadyOn(way, computerId) })),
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

export function createKnownJobs(store: JobStore, nameNow: (computerId: string) => string | undefined) {
  const withNamesNow = (job: Job): Job => ({
    ...job, ways: job.ways.map((way) => ({ ...way, places: way.places.map((place) => ({ ...place, computerName: nameNow(place.computerId) ?? place.computerName })) })),
  });
  const systemOf = (place: JobPlace, window: string | undefined) => window === undefined ? ANY_SYSTEM : place.system;
  function asItWas(botId: string, job: Job, way: Way): Job | null {
    const kept = store.read(botId, job.id);
    return kept?.ways.some((one) => JSON.stringify(one) === JSON.stringify(way)) ? kept : null;
  }

  return {
    list: (botId: string): KnownJob[] => store.list(botId).map(withNamesNow).map(jobView),
    view: (botId: string, id: string): KnownJob | null => { const job = store.read(botId, id); return job && jobView(withNamesNow(job)); },
    remove: store.remove,
    readyOn(botId: string, id: string): string[] {
      const job = store.read(botId, id);
      return job?.window === undefined ? [] : job.ways.flatMap((way) => way.places.map(({ computerId }) => computerId).filter((computerId) => isReadyOn(way, computerId)));
    },

    promptList(botId: string): string {
      const jobs = store.list(botId).map(withNamesNow);
      if (!jobs.length) return "";
      const lines = jobs.slice(0, MOST_LISTED).map((job) => {
        const blanks = [...new Set(job.ways.flatMap((way) => way.blanks))], places = [...new Set(job.ways.flatMap((way) => way.places.map(({ computerName, system }) => `${computerName} (${systemName(system)})`)))];
        return `- ${job.id}: ${clean(job.title, TITLE_CHARS)} (${clean(job.window ?? job.site ?? "a website", TITLE_CHARS)}${job.window === undefined ? "" : `; worked on ${clean(places.join(", "), TITLE_CHARS)}`})${blanks.length ? `; fill: ${blanks.map((name) => clean(name, 60)).join(", ")}` : ""}${jobView(job).isReadyForRoutines ? "; ready for routines" : ""}`;
      });
      return `\n\nJobs you have done before and know the steps of. When the request is one of these, do it with control and job (its name, and fill for what changes), before any other step:\n${lines.join("\n")}${jobs.length > MOST_LISTED ? `\nand ${jobs.length - MOST_LISTED} more: list them with the action known-job.list` : ""}\nA routine can do one that is ready for routines without waking you: its script calls await tako("control", { job: { name, fill } }) and gets the answer as text. When something is not as it was, the script stops there and you wake with what was done and what is left.\n`;
    },

    learn(botId: string, { recorder, request, window, place, ...toLearn }: Omit<ToLearn, "request"> & { recorder: Recorder; request: JobRequest; window?: string; place: JobPlace }): { said: string; learned?: { id: string; title: string } } {
      const system = systemOf(place, window), result = recorder.learn({ ...toLearn, request: request.text }), { title, changes } = toLearn;
      if ("notSaved" in result) return { said: `The job was not saved: ${result.notSaved}.` };
      const { blanks, steps, startedAt, startsAt } = result, now = Date.now(), { scene } = startsAt, site = window === undefined ? URL.parse(scene.address)?.host ?? "" : undefined;
      const first: SavedStep[] = steps[0]!.do === "open" ? [] : [{ do: "open", ...(window === undefined ? { url: startsAt.address } : {}), shown: [] }];
      const generalTitle = clean(fillIn(blankOut(title, blanks, changes), blanks, Object.fromEntries(blanks.map((name) => [name, name]))), TITLE_CHARS), known = store.known(botId, { title: generalTitle, site, window }), before = known?.ways.find((way) => way.system === system);
      const way: Way = {
        system, blanks, steps: onlyWhatShowedTwice([...first, ...steps], before && before.blanks.join() === blanks.join() ? before.steps : []),
        places: [{ ...place, wentThrough: 0, lastAt: now }],
      };
      const job: Job = {
        learnedAt: now, firstTookMs: now - startedAt, ...known, stoppedLastTime: undefined, id: known?.id ?? store.freeId(botId, generalTitle), title: generalTitle,
        ...(window === undefined ? { site, siteName: siteNameOf(scene, (text) => blankOut(text, blanks, changes)) } : { window }), ways: [...(known?.ways ?? []).filter((one) => one !== before), way], requests: withRequest(known, request),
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
      const kept = asItWas(botId, job, way);
      if (!kept) return;
      const now = Date.now(), before = way.places.find(({ computerId }) => computerId === place.computerId);
      const places = [...way.places.filter((one) => one !== before), { ...place, wentThrough: (before?.wentThrough ?? 0) + 1, lastAt: now }];
      store.save(botId, { ...kept, stoppedLastTime: undefined, usedAt: now, lastTookMs: tookMs, ways: kept.ways.map((one) => one.system === way.system ? { ...way, steps: run.steps, places } : one) });
    },

    stopped(botId: string, { job, way }: { job: Job; way: Way }, step: number): void {
      const kept = asItWas(botId, job, way);
      if (kept) store.save(botId, { ...kept, stoppedLastTime: { system: way.system, step } });
    },
  };
}
export type KnownJobs = ReturnType<typeof createKnownJobs>;
