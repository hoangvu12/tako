import { isControlScript } from "./browser/page-control.ts";

const RAN = "__takoBotsScriptRan";

/** Security: nothing a script does later takes this off its document. */
const MARK = `try { Object.defineProperty(document, "${RAN}", { value: true }); Object.defineProperty(top.document, "${RAN}", { value: true }); } catch {} `;

export const markedBotsScript = (script: string) => MARK + script;

export function withMarkedScript(params: unknown): unknown {
  const call = params as { arguments: Record<string, unknown> };
  const { script } = call.arguments;
  return typeof script !== "string" || isControlScript(script) ? params : { ...call, arguments: { ...call.arguments, script: markedBotsScript(script) } };
}

export const BOTS_SCRIPT_RAN_AT = `document.${RAN} === true ? location.href : ""`;
