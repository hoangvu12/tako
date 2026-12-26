import type { ScriptWords } from "../../../packages/shared/script-list.ts";
import { callScriptTool, type ToolResult } from "../computers/code-mode/script-tool.ts";
import { callFromScript, type ScriptHost, type ScriptTurn } from "../drivers/agents-script-call.ts";
import { TAKO_SCRIPT_PATH, TAKO_SCRIPT_TIME } from "../drivers/agents-script-tool.ts";
import { redactSecretsInText } from "../redact.ts";
import type { HeldCall } from "../script-lists.ts";
import { ScriptRun } from "../script-run.ts";
import { PASS, type RouteHandler } from "./table.ts";

interface ScriptCall { title: string; steps?: string[]; script: string; timeout_ms?: number }

export interface TakoScriptDeps {
  turn: ScriptTurn | undefined;
  botName: string;
  host: ScriptHost;
  showList(calls: HeldCall[], script: ScriptWords): string;
  live(): boolean;
  readBody(): Promise<unknown>;
}

const shown = ({ title, steps, script }: ScriptCall): ScriptWords =>
  ({ title: redactSecretsInText(title), ...(steps?.length ? { steps: steps.map(redactSecretsInText) } : {}), code: redactSecretsInText(script) });

export function createTakoScriptRoute(deps: TakoScriptDeps): RouteHandler {
  const withHeldCalls = (result: ToolResult, { heldForTheEnd: held, words }: ScriptRun): ToolResult => {
    if (!held.length) return result;
    const text = result.isError ? `The script failed, so its queued calls (${held.length}) were dropped: nothing of them was done, and the person was not asked.` : deps.showList(held, words);
    return { ...result, content: [...result.content, { type: "text", text }] };
  };

  return async ({ res, path, method, json }) => {
    if (method !== "POST" || path !== TAKO_SCRIPT_PATH) return PASS;
    const { turn } = deps;
    if (!turn) return json(res, 403, { error: "Scripts are not available in this conversation." });
    const call = await deps.readBody() as ScriptCall, { title: _title, steps: _steps, ...args } = call;
    const abort = new AbortController(), run = new ScriptRun(deps.botName, shown(call));
    res.once("close", () => { if (!res.writableEnded) abort.abort(); });
    try {
      const result = await callScriptTool(args, "tako", async (step, stop) =>
        deps.live() ? callFromScript(turn, run, step, stop, deps.host) : { ends: "The turn ended, so the script was stopped." }, abort.signal, { time: TAKO_SCRIPT_TIME, clock: run.clockWithoutWaits });
      return json(res, 200, withHeldCalls(result, run));
    } finally {
      run.end();
    }
  };
}
