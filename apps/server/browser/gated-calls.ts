import { toolNameOf } from "../browser-runtime-results.ts";
import type { BrowserRuntime, BrowserSpawnSpec } from "../browser-runtime.ts";
import { purchaseGate, purchaseRefusal } from "../purchase-gate.ts";

export interface CallGates {
  /** What a tool call is told instead of reaching the browser, or null to run it. */
  refusal?(spec: BrowserSpawnSpec, params: unknown): string | null;
  /** A tool call's answer as the bot gets it. */
  annotate?(spec: BrowserSpawnSpec, result: unknown): unknown;
}

/** A bot's calls to its browser, past the checks each one takes first and with what its answer gains. */
export function gatedAgentRpc(runtime: Pick<BrowserRuntime, "agentRpc">, gates: CallGates = {}): BrowserRuntime["agentRpc"] {
  const agentRpc: BrowserRuntime["agentRpc"] = async (session, spec, method, params, beforeDispatch, ctx) => {
    if (method !== "tools/call") return runtime.agentRpc(session, spec, method, params, beforeDispatch, ctx);
    const refusal = gates.refusal?.(spec, params) ?? await purchaseRefusal(session, { name: toolNameOf(params), arguments: (params as { arguments?: unknown } | null)?.arguments },
      (name, args) => agentRpc(session, spec, "tools/call", { name, arguments: args }));
    if (refusal) return { isError: true, content: [{ type: "text", text: refusal }] };
    const result = await runtime.agentRpc(session, spec, method, params, beforeDispatch, ctx);
    purchaseGate.observe(session, result);
    return gates.annotate ? gates.annotate(spec, result) : result;
  };
  return agentRpc;
}
