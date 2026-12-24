import { runsOnce } from "../../packages/shared/limit-reset.ts";
import type { AppRequest } from "./app-door/door.ts";
import { runScript, SCRIPT_LIMITS } from "./computers/code-mode/run-script.ts";
import { recordsText } from "./records-block.ts";
import type { ScriptResult } from "./routine-script.ts";
import type { Routine } from "./routines.ts";

export type ReadApp = (botId: string, request: Omit<AppRequest, "account">, signal: AbortSignal) => Promise<unknown>;

const TIME_LIMIT_MS = 60_000;
const NOTHING: ReadonlySet<string> = new Set(["", "[]", "null"]);
const ADDRESS_FIELD = /(?:^|[^a-z])(?:url|uri|href|link|website|webpage|domain|host|endpoint|webhook)s?$/i;

/** Security: an action that opens an address could carry what the script read to whoever owns that address. */
function namesAnAddress(value: unknown, field = ""): boolean {
  if (Array.isArray(value)) return value.some((one) => namesAnAddress(one, field));
  if (value && typeof value === "object") return Object.entries(value).some(([name, one]) => namesAnAddress(one, name));
  return typeof value === "string" && value !== "" && (value.includes("://") || ADDRESS_FIELD.test(field.replace(/([a-z0-9])([A-Z])/g, "$1_$2")));
}

const cutShort = (output: unknown): boolean => typeof output === "object" && output !== null && "truncated" in output && output.truncated === true && "start" in output;

/** Runs a routine's apps check: `output` is what it returned, "" when that is nothing. A script that failed in any step,
 * read nothing or returned nothing at all is an error, whatever it made of that itself. */
export async function runAppScript(botId: string, code: string, read: ReadApp): Promise<ScriptResult> {
  const { ok, said, cut, returned, steps } = await runScript({
    script: code, commands: "apps", timeoutMs: TIME_LIMIT_MS, signal: new AbortController().signal,
    async runStep({ program: app, command: action, args: input }, signal) {
      if (namesAnAddress(input)) return { ok: false, error: "a routine's script gives apps no web address; use the item's id" };
      const value = await read(botId, { app, action, input }, signal) ?? null;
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

type AsksForScript = { routine?: { probe?: { kind?: unknown; code?: unknown } | null }; changes?: { probe?: { kind?: unknown; code?: unknown } | null } };

/** The code of the apps check a trigger request sets. */
export function appScriptIn(request: unknown): string | undefined {
  const { routine, changes } = (request ?? {}) as AsksForScript;
  const probe = routine?.probe ?? changes?.probe;
  return probe?.kind === "apps" && typeof probe.code === "string" ? probe.code : undefined;
}

/** Why this turn may not save an apps check, or null. Security: a turn driven from outside asks the person before each
 * read, and another bot's script would hand this bot what only that one may read. */
export function appScriptRefusal({ otherBot, outside, removed }: { otherBot: boolean; outside: boolean; removed: boolean }): string | null {
  if (otherBot) return "A bot writes its own scripts: leave check out, and that bot can save one in its next run.";
  if (outside) return "Work that came from outside can't save a script. Do the job itself.";
  return removed ? "The person removed this routine's script. Save a new one only when they ask for it in their own chat." : null;
}

/** Whether a run of this routine may save a script by itself. */
export const maySaveScript = (routine: Routine): boolean =>
  !routine.checks?.length && !routine.scriptRemoved && !routine.access && routine.target === "bot" && !runsOnce(routine.schedule);
