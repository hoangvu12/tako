import type { ScriptStep, StepAnswer } from "../computers/code-mode/run-script.ts";
import { callScriptTool, textOf, type ToolResult } from "../computers/code-mode/script-tool.ts";
import { TAKO_SCRIPT_PATH } from "../drivers/agents-script-tool.ts";
import { takoCommandsMcp, type TakoTurn } from "../drivers/tako-commands-mcp.ts";
import { PASS, type RouteHandler } from "./table.ts";

type Reply = { error: { message: string } } | { error?: undefined; result: ToolResult & { waitsForPerson?: true } };

export function createTakoScriptRoute(deps: { turn: TakoTurn | undefined; live(): boolean; readBody(): Promise<unknown> }): RouteHandler {
  return async ({ res, path, method, json }) => {
    if (method !== "POST" || path !== TAKO_SCRIPT_PATH) return PASS;
    const { turn } = deps;
    if (!turn) return json(res, 403, { error: "Scripts are not available in this conversation." });
    const args = await deps.readBody(), abort = new AbortController();
    res.once("close", () => { if (!res.writableEnded) abort.abort(); });

    async function runStep({ command, args: input }: ScriptStep, stop: AbortSignal): Promise<StepAnswer> {
      if (!deps.live()) return { ends: "The turn ended, so the script was stopped." };
      const call = takoCommandsMcp(turn!, { stop, wholeResults: true });
      const reply = await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: command, arguments: input } }) as Reply;
      if (reply.error) return { ends: reply.error.message };
      const { result } = reply, text = textOf(result);
      if (result.waitsForPerson) return { ends: text };
      return result.isError ? { ok: false, error: text } : { ok: true, value: result.structuredContent ?? text };
    }

    return json(res, 200, await callScriptTool(args, "tako", runStep, abort.signal));
  };
}
