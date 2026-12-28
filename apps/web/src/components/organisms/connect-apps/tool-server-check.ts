import { activeLocale, t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { CHAT_TOOL_LIMIT, chatToolBudgetFit } from "../../../../../../packages/shared/tool-budget";
import { isRemoteMcpListing, type McpServerListing } from "./mcp-draft";

export interface ProbeResult {
  ok: boolean;
  tools?: Array<{ name: string; description?: string }>;
  total?: number;
  error?: string;
  auth?: "required";
  reason?: "keys" | "unreachable" | "timeout";
  status?: number;
  saved?: boolean;
}

type ToolServerTest = (name: string, signal: AbortSignal) => Promise<ProbeResult>;

export async function toolsCheck(
  name: string,
  test: ToolServerTest,
  signal: AbortSignal,
): Promise<ProbeResult> {
  try {
    return await test(name, signal);
  } catch (cause) {
    if (signal.aborted) throw cause;
    return { ok: false, error: friendlyError(cause), reason: "unreachable" };
  }
}

export async function signedInToolsCheck(
  name: string,
  test: ToolServerTest,
  signal: AbortSignal,
  service: string,
): Promise<ProbeResult> {
  const tested = await toolsCheck(name, test, signal);
  if (tested.ok) return tested;
  const reason = (tested.error ?? "").trim();
  return { ...tested, error: t("hostedMcp.testFailed", { service, reason: reason && !/[.!?]$/.test(reason) ? `${reason}.` : reason }) };
}

/** Security: names the headers, never their values. */
export function failureReason(server: McpServerListing, result: ProbeResult): string {
  if (result.reason !== "keys" || !isRemoteMcpListing(server)) return result.error ?? "";
  const reason = result.status ? `HTTP ${result.status}` : "unauthorized";
  if (!server.headerKeys.length) return t("mcp.check.keysNeeded", { reason });
  return t("mcp.check.keysRefused", { reason, names: new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(server.headerKeys) });
}

export function connectedLabel(result: Pick<ProbeResult, "tools" | "total">): string {
  const count = Math.max(result.total ?? 0, result.tools?.length ?? 0);
  if (!count) return t("mcp.check.connectedNone");
  const connected = count === 1 ? t("mcp.check.connectedOne") : t("mcp.check.connectedMany", { count });
  const fit = chatToolBudgetFit(count);
  return fit === "fits" ? connected : `${connected}. ${t(fit === "exceeds" ? "mcp.check.overLimit" : "mcp.check.crowdsLimit", { count, limit: CHAT_TOOL_LIMIT })}`;
}
