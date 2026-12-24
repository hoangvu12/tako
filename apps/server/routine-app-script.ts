import { runsOnce } from "../../packages/shared/limit-reset.ts";
import type { RoutineProbe } from "../../packages/shared/routines.ts";
import type { AppRequest } from "./app-door/door.ts";
import { runScript, SCRIPT_LIMITS } from "./computers/code-mode/run-script.ts";
import { recordsText } from "./records-block.ts";
import type { ScriptResult } from "./routine-script.ts";
import type { Routine } from "./routines.ts";

export type ReadApp = (botId: string, request: Omit<AppRequest, "account">, signal: AbortSignal) => Promise<unknown>;

const TIME_LIMIT_MS = 60_000;
const NOTHING: ReadonlySet<string> = new Set(["", "[]", "null"]);
const ADDRESS_FIELD = /(?:^|[^a-z])(?:url|uri|href|link|website|webpage|domain|host|endpoint|webhook)s?$/i;
const LOADS_AN_ADDRESS = /:\/\/|\bhttps?:|<[a-z!][^>]*>|\]\(|\burl\(/i;
const READS_AT_ONCE = 4;

function* stringsIn(value: unknown, field = ""): Generator<{ field: string; text: string }> {
  if (typeof value === "string") yield { field, text: value };
  else if (Array.isArray(value)) for (const one of value) yield* stringsIn(one, field);
  else if (value && typeof value === "object") for (const [name, one] of Object.entries(value)) yield* stringsIn(one, name);
}

const namesAnAddress = ({ field, text }: { field: string; text: string }): boolean =>
  text !== "" && (LOADS_AN_ADDRESS.test(text) || ADDRESS_FIELD.test(field.replace(/([a-z0-9])([A-Z])/g, "$1_$2")));

const cutShort = (output: unknown): boolean => typeof output === "object" && output !== null && "truncated" in output && output.truncated === true && "start" in output;

export async function runAppScript(botId: string, code: string, read: ReadApp): Promise<ScriptResult> {
  const answered = new Map<string, Set<string>>();
  const lanes: Promise<unknown>[] = Array.from({ length: READS_AT_ONCE }, () => Promise.resolve());
  let asked = 0;
  const { ok, said, cut, returned, steps } = await runScript({
    script: code, commands: "apps", timeoutMs: TIME_LIMIT_MS, signal: new AbortController().signal,
    async runStep({ program: app, command: action, args: input }, signal) {
      const fromThisApp = answered.get(app) ?? new Set<string>();
      answered.set(app, fromThisApp);
      if ([...stringsIn(input)].some((one) => namesAnAddress(one) && !fromThisApp.has(one.text))) {
        return { ok: false, error: "a routine's script gives apps no web address but one the same app just answered; use the item's id" };
      }
      const lane = asked++ % READS_AT_ONCE;
      const reading = lanes[lane]!.then(() => {
        signal.throwIfAborted();
        return read(botId, { app, action, input }, signal);
      });
      lanes[lane] = reading.catch(() => {});
      const value = await reading ?? null;
      for (const { text } of stringsIn(value)) fromThisApp.add(text);
      return cutShort(value) ? { ok: false, error: "the answer is over 1 MB and came back cut off; ask for less" } : { ok: true, value };
    },
  });
  const failed = steps.find((step) => step.state !== "done");
  const wrong = !ok ? said
    : failed ? recordsText("the routine's own script", `${failed.label}: ${failed.error ?? "did not finish"}`)
    : !steps.length ? "It read no app."
    : returned === undefined ? "It returned nothing. It has to end with return: what it found, or [] when there is nothing."
    : cut ? `It returned more than ${SCRIPT_LIMITS.outputChars} characters. Return only what the job needs.`
    : null;
  if (wrong !== null) return { ok: false, error: wrong };
  return { ok: true, output: NOTHING.has(returned!.trim()) ? "" : returned!.trim() };
}

export const appsProbe = (code: string): RoutineProbe => ({ kind: "apps", url: "", code });

type AsksForScript = { routine?: { probe?: { kind?: unknown; code?: unknown } | null }; changes?: { probe?: { kind?: unknown; code?: unknown } | null } };

export function appScriptIn(request: unknown): string | undefined {
  const { routine, changes } = (request ?? {}) as AsksForScript;
  const probe = routine?.probe ?? changes?.probe;
  return (probe?.kind === "apps" || probe?.kind === "event") && typeof probe.code === "string" ? probe.code : undefined;
}

export function appScriptRefusal({ otherBot, outside, removed }: { otherBot: boolean; outside: boolean; removed: boolean }): string | null {
  if (otherBot) return "A bot writes its own scripts: leave check out, and that bot can save one in its next run.";
  if (outside) return "Work that came from outside can't save a script. Do the job itself.";
  return removed ? "This routine's script was removed. Save a new one only when the person asks for it in their own chat." : null;
}

export const runMaySaveScript = (routine: Routine): boolean =>
  !routine.checks?.length && !routine.scriptRemoved && !routine.access && routine.target === "bot" && !runsOnce(routine.schedule);
