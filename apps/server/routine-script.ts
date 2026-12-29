import { createHash } from "node:crypto";

import { runsOnce } from "../../packages/shared/limit-reset.ts";
import type { RoutineProbe } from "../../packages/shared/routines.ts";
import { runScript, type ScriptStep } from "./computers/code-mode/run-script.ts";
import { callFromScript, type ScriptHost, type ScriptTurn } from "./drivers/agents-script-call.ts";
import { TAKO_SCRIPT_TIME } from "./drivers/agents-script-tool.ts";
import type { EarlierAnswer } from "./permissions/decide.ts";
import { redactSecretsInText } from "./redact.ts";
import type { Routine } from "./routines.ts";
import { ScriptRun } from "./script-run.ts";
import { NEXT_STEP_LEAD } from "./tool-next-step.ts";

export const SCRIPT_OUTPUT_MAX = 64 * 1024;
const NOTHING: ReadonlySet<string> = new Set(["", "[]", "null"]);
const SHOWN_STEP_CHARS = 1_000;

export type ScriptOutcome =
  | { outcome: "returned"; output: string; onlySave?: string }
  | { outcome: "would-change"; step: string }
  | { outcome: "needs-yes" | "blocked"; step: string; said: string }
  | { outcome: "refused-before"; step: string; earlierAnswer: EarlierAnswer; said?: string }
  | { outcome: "computer-off"; said: string }
  | { outcome: "failed"; said: string };

export const savedScriptId = (botId: string, code: string): string => createHash("sha256").update(JSON.stringify([botId, code])).digest("hex").slice(0, 32);

export interface SavedScriptRun {
  bot: { id: string; name: string };
  code: string;
  title: string;
  scheduleInstructions?: string;
  onlyLooks: boolean;
  timeoutMs?: number;
  live(): boolean;
}

const inWords = ({ command, args }: ScriptStep): string => redactSecretsInText(`${command} ${JSON.stringify(args)}`).slice(0, SHOWN_STEP_CHARS);

export async function runSavedScript({ bot, code, title, scheduleInstructions, onlyLooks, timeoutMs = TAKO_SCRIPT_TIME.maxMs, live }: SavedScriptRun, connect: (run: ScriptRun) => { turn: ScriptTurn; host: ScriptHost; end(): void }): Promise<ScriptOutcome> {
  const saved = { id: savedScriptId(bot.id, code), ...(scheduleInstructions === undefined ? {} : { scheduleInstructions }) };
  const run = new ScriptRun(bot.name, { title, code: redactSecretsInText(code) }, { saved, onlyLooks }), { turn, host, end } = connect(run);
  const refused = new Map<ScriptStep, EarlierAnswer>();
  let stoppedAt = "", refusedLast: ScriptStep | undefined;
  try {
    const { ok, text, returned, failedOn, threw } = await runScript({
      script: code, commands: "tako", timeoutMs, signal: new AbortController().signal, clock: run.clockWithoutWaits,
      async runStep(step, signal) {
        if (!live()) return { ends: "The work that started this script ended, so it was stopped." };
        const answer = await callFromScript(turn, run, step, signal, host);
        if (run.stop) stoppedAt ||= inWords(step);
        const refusal = "error" in answer ? run.refusals.find(({ text: why }) => answer.error.includes(why)) : undefined;
        if (refusal) refused.set(step, refusal.earlierAnswer);
        refusedLast = refusal && step;
        return answer;
      },
    });
    if (run.stop?.why === "would-change") return { outcome: "would-change", step: stoppedAt };
    if (run.stop?.why === "blocked") return { outcome: "blocked", step: stoppedAt, said: run.stop.says };
    if (run.stop) return { outcome: "needs-yes", step: stoppedAt, said: [run.stop.because, text].filter(Boolean).join("\n") };
    const earlierAnswer = run.alone && failedOn ? refused.get(failedOn) : undefined;
    if (failedOn && earlierAnswer) return { outcome: "refused-before", step: inWords(failedOn), earlierAnswer };
    if (!ok && run.computerOff) return { outcome: "computer-off", said: run.computerOff };
    const behindItsError = run.alone && threw && !failedOn && refusedLast ? refused.get(refusedLast) : undefined;
    if (refusedLast && behindItsError) return { outcome: "refused-before", step: inWords(refusedLast), earlierAnswer: behindItsError, said: text };
    if (!ok) return { outcome: "failed", said: text };
    const output = returned?.trim() ?? "", onlySave = onlySaveIn(output);
    if (output.length > SCRIPT_OUTPUT_MAX) return { outcome: "failed", said: `It returned more than ${SCRIPT_OUTPUT_MAX} characters.` };
    if (onlySave !== undefined) return { outcome: "returned", output: "", onlySave };
    return { outcome: "returned", output: NOTHING.has(output) ? "" : output };
  } finally {
    run.end();
    end();
  }
}

function onlySaveIn(output: string): string | undefined {
  try {
    const { onlySave } = JSON.parse(output) as { onlySave?: unknown };
    return typeof onlySave === "string" ? onlySave : undefined;
  } catch {
    return undefined;
  }
}

export function scriptInWords(asked: RoutineProbe, before: RoutineProbe | undefined): RoutineProbe | { error: string } {
  const says = asked.says ?? before?.says;
  return says ? { ...asked, says } : { error: "A script check needs says: what it looks for, in the person's language, such as \"New messages from Rosa about the menu\". They read it on the routine's page." };
}

export const triedAndFailed = (code: string, said: string): string =>
  `The script was tried once and failed, so nothing was saved. ${said}${/\bssh\b/.test(code) ? `\n\n${NEXT_STEP_LEAD}reach their other computers with run_command's device, a name from list_devices, not over SSH.` : ""}`;

export const scriptProbe = (code: string): RoutineProbe => ({ kind: "script", url: "", code });

type AsksForScript = { probe?: { code?: unknown } | null; routine?: unknown; changes?: unknown };

export function scriptIn(request: unknown): string | undefined {
  if (!request || typeof request !== "object") return undefined;
  const { probe, routine, changes } = request as AsksForScript;
  return typeof probe?.code === "string" ? probe.code : scriptIn(routine) ?? scriptIn(changes);
}

export function scriptRefusal({ otherBot, removed }: { otherBot: boolean; removed: boolean }): string | null {
  if (otherBot) return "A bot writes its own scripts: leave check out, and that bot can save one in its next run.";
  return removed ? "This routine's script was removed. Save a new one only when the person asks for it in their own chat." : null;
}

export const scriptRoutineRefusal = (body: unknown, owner: boolean): string | null =>
  scriptIn(body) !== undefined && !owner ? "Only this computer's owner can set up a script." : null;

export const runMaySaveScript = (routine: Routine): boolean =>
  !routine.checks?.length && !routine.scriptRemoved && !routine.access && routine.target === "bot" && !runsOnce(routine.schedule);
