import { z } from "zod";

import type { ToolResult } from "../computers/code-mode/script-tool.ts";
import { DESKTOP_TOOLS_BESIDE_CONTROL } from "../computers/device-control/desktop-tools.ts";
import { HARNESS_CALL_BUDGET_MS } from "../harness-budget.ts";
import { oneAtATime } from "../one-at-a-time.ts";
import { BROWSER_CONTROL_TOOL } from "../browser/control-step.ts";
import { PAY_ALONE_IN_A_LIST, PURCHASE_REFUSAL } from "../purchase-gate.ts";
import { CONTROL_DEFINITION, CONTROL_INPUT, CONTROL_TOOL } from "./control-tool.ts";
import type { JobPlace, JobRequest, KnownJobs } from "./jobs/known-jobs.ts";
import { Recorder } from "./jobs/recorder.ts";
import { runJob, type JobRun } from "./jobs/run-job.ts";
import { StepFailed, type Screen } from "./screen.ts";
import { doJob, doSteps, runOnScreen, type Listed, type StepRunner } from "./step-list.ts";
import { programScreen } from "./program.ts";
import { websiteScreen } from "./website.ts";
import { plainName } from "./words.ts";

export interface ControlTurn { botId: string; threadId: string; generation: string }

export interface ControlToolsDeps<Turn extends ControlTurn> {
  isOn(): boolean;
  jobs: Pick<KnownJobs, "prepare" | "learn" | "wentThrough" | "stopped" | "readyOn">;
  isWithoutAi(turn: Turn): boolean;
  goToOneOf(turn: Turn, computerIds: readonly string[]): void;
  request(turn: Turn): JobRequest;
  place(turn: Turn, isWebsite: boolean): JobPlace;
  told(turn: Turn, what: "learned" | "used", job: { id: string; title: string }): void;
  hasBrowser(turn: Turn): boolean;
  browser(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal, isOneOfSeveral: boolean): Promise<ToolResult>;
  computer(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult>;
}

const ANSWER_RESERVE_MS = 15_000, MOST_LISTS = 500;
const AS_IT_IS = "";
const STAY_BESIDE_IT: Readonly<Record<string, string>> = {
  agent_browser_screenshot: AS_IT_IS, agent_browser_hover: AS_IT_IS, agent_browser_upload: AS_IT_IS, agent_browser_dialog: AS_IT_IS, agent_browser_close: AS_IT_IS, restart_browser: AS_IT_IS,
  agent_browser_tab_new: AS_IT_IS, agent_browser_tab_list: AS_IT_IS, agent_browser_tab_switch: AS_IT_IS, agent_browser_tab_close: AS_IT_IS,
  agent_browser_snapshot: "for the refs or selectors that hover, upload and the tools here need, and for the addresses of links",
  agent_browser_read: "for a long page, only a part of it, or its outline",
  agent_browser_eval: "for what no step can do or read",
  agent_browser_click: "for another mouse button, held keys or a link in a new tab",
  agent_browser_type: "for a field that needs its keys one by one",
  agent_browser_select: "for choosing several options at once",
  agent_browser_scroll: "for scrolling sideways or inside one part of the page",
  agent_browser_wait_for_selector: "for something without a text to wait for",
};
const ONLY_LOOK: ReadonlySet<string> = new Set(["agent_browser_screenshot", "agent_browser_tab_list", "agent_browser_snapshot", "agent_browser_read", "agent_browser_wait_for_selector", "desktop_observe"]);

const LEAVES_PAYING_TO_THE_BOT: ReadonlySet<string> = new Set([PURCHASE_REFUSAL, PAY_ALONE_IN_A_LIST]);

const refused = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });
const toolsIn = (listed: unknown) => z.object({ tools: z.array(z.looseObject({ name: z.string() })) }).parse(listed).tools;

function besideControl(tool: ReturnType<typeof toolsIn>[number]) {
  const when = STAY_BESIDE_IT[tool.name];
  return when === undefined ? [] : [when ? { ...tool, description: `Only ${when}; otherwise use ${CONTROL_TOOL}. ${String(tool.description)}` } : tool];
}

export function createControlTools<Turn extends ControlTurn>(deps: ControlToolsDeps<Turn>) {
  const listedIn = new Map<string, Listed>(), recorders = new Map<string, { requestId: string; recorder: Recorder }>(), otherActs = new Map<string, { requestId: string; at: number }>();
  const inTurn = oneAtATime();
  const keep = <Kept>(map: Map<string, Kept>, key: string, kept: Kept) => {
    map.delete(key);
    map.set(key, kept);
    if (map.size > MOST_LISTS) map.delete(map.keys().next().value!);
    return kept;
  };
  const recorderFor = (key: string, requestId: string): Recorder => {
    const known = recorders.get(key);
    return (known?.requestId === requestId ? known : keep(recorders, key, { requestId, recorder: new Recorder() })).recorder;
  };

  const surfaceOf = (turn: Turn, isWebsite: boolean) => `${turn.threadId} ${isWebsite ? "website" : "program"}`;
  const keyOf = (turn: Turn, at: string | undefined) => `${turn.threadId} ${plainName(at ?? "")}`;

  async function call(turn: Turn, { window, steps, job: use, learn }: z.output<typeof CONTROL_INPUT>, signal: AbortSignal, calledAt: number): Promise<ToolResult> {
    const isWithoutAi = deps.isWithoutAi(turn);
    if (isWithoutAi && (!use || use.again)) return refused(`A script of a routine can only do a job you know, once in a run: ${CONTROL_TOOL} with job.`);
    if (isWithoutAi) deps.goToOneOf(turn, deps.jobs.readyOn(turn.botId, use!.name));
    const request = deps.request(turn), done = (at: string | undefined) => recorderFor(keyOf(turn, at), request.id);
    const ready = use && deps.jobs.prepare(turn.botId, use, request, (job, name) => done(job.window).hasPressed(name, job.site), (at) => deps.place(turn, at === undefined));
    if (ready && "refused" in ready) return refused(`The job was not started: ${ready.refused}.`);
    if (isWithoutAi && !ready!.hasGoneThrough) return refused(`The job was not started: it has not gone through a second time on ${ready!.place.computerName}, and only after that a script may do it. Do it yourself this time.`);
    const at = ready ? ready.job.window : window, key = keyOf(turn, at), recorder = done(at);
    if (at === undefined && !deps.hasBrowser(turn)) return refused(`${CONTROL_TOOL} ran nothing: there is no browser in this conversation. Give window, the title of a program's window.`);
    const isOneOfSeveral = steps?.length !== 1 || steps[0]!.do === "script";
    const run = <Answer>(work: (screen: Screen) => (runner: StepRunner) => Promise<Answer>) => {
      const screen = at === undefined ? websiteScreen((tool, given) => deps.browser(turn, tool, given, signal, isOneOfSeveral)) : programScreen((tool, given) => deps.computer(turn, tool, given, signal), at);
      return { screen, listed: listedIn.get(key), signal, budgetMs: calledAt + HARNESS_CALL_BUDGET_MS - ANSWER_RESERVE_MS - Date.now(), recorder, run: work(screen) };
    };
    const learned = (): string => {
      const other = otherActs.get(surfaceOf(turn, at === undefined));
      const { said, learned: job } = deps.jobs.learn(turn.botId, { recorder, ...learn!, otherActAt: other?.requestId === request.id ? other.at : 0, request, window: at, place: deps.place(turn, at === undefined) });
      if (job) { recorders.delete(key); deps.told(turn, "learned", job); }
      return said;
    };
    if (ready) {
      const began = Date.now();
      let ran: JobRun | null = null;
      const { result, listed } = await runOnScreen(run((screen) => doJob(async (runner) => {
        ready.begins();
        return ran = await runJob({ way: ready.way, fill: use!.fill, hasGoneThrough: ready.hasGoneThrough, screen, runner });
      })));
      keep(listedIn, key, listed);
      const { stoppedAt, why } = ran!;
      if (stoppedAt === null) { recorders.delete(key); deps.jobs.wentThrough(turn.botId, ready, ran!, Date.now() - began); }
      else if (!LEAVES_PAYING_TO_THE_BOT.has(why)) deps.jobs.stopped(turn.botId, ready, stoppedAt);
      if (isWithoutAi) return stoppedAt === null ? result : { ...result, isError: true };
      deps.told(turn, "used", { id: ready.job.id, title: ready.job.title });
      return { ...result, content: [{ type: "text", text: `Job: ${JSON.stringify(ready.job.title)}` }, ...result.content] };
    }
    if (!steps) return { content: [{ type: "text", text: learned() }] };
    const { result, listed, isThrough } = await runOnScreen(run(() => doSteps(steps)));
    keep(listedIn, key, listed);
    if (!learn) return result;
    const said = isThrough ? learned() : "The job was not saved, because the list did not go through. Give learn again when the job is done.";
    return { ...result, content: [{ type: "text", text: said }, ...result.content] };
  }

  return {
    takes: (name: unknown): boolean => name === CONTROL_TOOL && deps.isOn() || name === BROWSER_CONTROL_TOOL,
    browserTools: (listed: unknown): unknown =>
      deps.isOn() ? { tools: [CONTROL_DEFINITION, ...toolsIn(listed).flatMap(besideControl)] } : listed,
    computerTools: (turn: Turn, listed: { tools: unknown[] }): { tools: unknown[] } =>
      deps.isOn() ? { tools: [...(deps.hasBrowser(turn) ? [] : [CONTROL_DEFINITION]), ...DESKTOP_TOOLS_BESIDE_CONTROL] } : listed,
    usedOther(turn: Turn, name: unknown, isWebsite: boolean): void {
      if (deps.isOn() && !ONLY_LOOK.has(String(name))) keep(otherActs, surfaceOf(turn, isWebsite), { requestId: deps.request(turn).id, at: Date.now() });
    },
    async call(turn: Turn, name: unknown, args: unknown, signal: AbortSignal): Promise<ToolResult> {
      if (name !== CONTROL_TOOL) return refused(`There is no tool ${String(name)}.`);
      const input = CONTROL_INPUT.safeParse(args), calledAt = Date.now(), isWithoutAi = deps.isWithoutAi(turn);
      const ending = (result: ToolResult, endsScript: boolean): ToolResult => endsScript && result.isError ? { ...result, endsScript: true } : result;
      if (!input.success) return ending(refused(`${CONTROL_TOOL} ran nothing: ${z.prettifyError(input.error)}`), isWithoutAi);
      try { return ending(await inTurn(turn.generation, () => call(turn, input.data, signal, calledAt)), isWithoutAi); }
      catch (error) {
        if (error instanceof StepFailed) return ending(refused(error.message), error.endsList || isWithoutAi);
        throw error;
      }
    },
  };
}
