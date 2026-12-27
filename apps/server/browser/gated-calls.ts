import type { BrowserRuntime, BrowserSpawnSpec } from "../browser-runtime.ts";
import { browserPages } from "./step-kind.ts";

export interface CallGates {
  refusal?(spec: BrowserSpawnSpec, params: unknown): string | null;
  annotate?(spec: BrowserSpawnSpec, result: unknown): unknown;
}

export function gatedAgentRpc(runtime: Pick<BrowserRuntime, "agentRpc">, gates: CallGates = {}): BrowserRuntime["agentRpc"] {
  return async (session, spec, method, params, beforeDispatch, ctx) => {
    if (method !== "tools/call") return runtime.agentRpc(session, spec, method, params, beforeDispatch, ctx);
    const refusal = gates.refusal?.(spec, params);
    if (refusal) return { isError: true, content: [{ type: "text", text: refusal }] };
    const result = await runtime.agentRpc(session, spec, method, params, beforeDispatch, ctx);
    browserPages.observe(session, result);
    return gates.annotate ? gates.annotate(spec, result) : result;
  };
}
