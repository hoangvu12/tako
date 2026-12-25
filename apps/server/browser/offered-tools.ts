import { RELAYED_TOOL_SPECS } from "../browser-relayed-tools.ts";
import { BROWSER_RESTART_TOOL } from "../browser-refusals.ts";
import { AGENT_BROWSER_BATCH_SPEC } from "./agent-browser-batch.ts";
import { BROWSER_GUIDE_SPEC } from "./guide.ts";

const BROWSER_RESTART_TOOL_SPEC = {
  name: BROWSER_RESTART_TOOL,
  description: "Close and restart your browser. Use this only when a browser tool says the browser must be restarted, or it stays busy after a call that did not answer. Every open tab is closed and unsaved page state such as form input is lost; sign-ins stay unless it is a temporary browser. Afterwards open the page you need again and check whether the interrupted action already happened before repeating it.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
};

/** agent-browser's own dialog tools would be a second way to answer a page's question, and its saved flows are files no
 * person or other bot sees. */
const NOT_OFFERED = /^agent_browser_(?:dialog|flow)_/u;

export function withTakoTools(result: unknown): unknown {
  if (!result || typeof result !== "object" || !Array.isArray((result as { tools?: unknown }).tools)) return result;
  const own = [BROWSER_GUIDE_SPEC, ...RELAYED_TOOL_SPECS, AGENT_BROWSER_BATCH_SPEC, BROWSER_RESTART_TOOL_SPEC];
  const tools = ((result as { tools: unknown[] }).tools).filter((tool) => {
    const name = String((tool as { name?: unknown } | null)?.name);
    return !NOT_OFFERED.test(name) && !own.some((spec) => spec.name === name);
  });
  return { ...result, tools: [...tools, ...own] };
}
