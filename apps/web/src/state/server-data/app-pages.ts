import { api, ApiError } from "@/state/store";
import type { AppBlockedReason, AppDocument, AppSource } from "../../../../../packages/shared/app";
import { RPC_HOST_REFUSED, type AppContextUpdate, type AppRpcMethod, type JsonRpcError } from "../../../../../packages/shared/app-frame/bridge";
import { isRecord } from "../../../../../packages/shared/json";
import { friendlyError } from "@/lib/plain-error";
import type { Read } from "./read";
import { useRead } from "./use-read";

function appDocumentPath(threadId: string, messageId: string): string {
  return `/api/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/app`;
}

function appActionPath(botId: string, messageId: string, action: "rpc" | "context"): string {
  return `/api/bots/${encodeURIComponent(botId)}/apps/${encodeURIComponent(messageId)}/${action}`;
}

export type AppFetchFailure = { offline: true } | { offline: false; error: string };

class IncompletePage extends Error {}

function failureOf(error: Error): AppFetchFailure {
  if (error instanceof IncompletePage) return { offline: false, error: error.message };
  if (error instanceof ApiError) return { offline: false, error: friendlyError(error) };
  return { offline: true };
}

export interface WantedAppPage {
  threadId: string;
  messageId: string;
  source: AppSource;
  doc: string;
  olderRev?: number;
}

const A_PAGE_STAYS_AS_IT_WAS_MADE = { afterMs: Infinity };
const ITS_SERVER_MAY_BE_SIGNED_OUT_OR_REMOVED = { on: ["mcp.changed"], afterMs: 60_000 } as const;

const pageOf = ({ threadId, messageId, source, doc, olderRev }: WantedAppPage): Read<AppDocument> => ({
  path: `${appDocumentPath(threadId, messageId)}?${new URLSearchParams({ origin: window.location.origin, ...(olderRev === undefined ? {} : { rev: String(olderRev) }) })}`,
  due: source === "html" ? A_PAGE_STAYS_AS_IT_WAS_MADE : ITS_SERVER_MAY_BE_SIGNED_OUT_OR_REMOVED,
  workedOutFrom: doc,
  answer: (body) => {
    if (!isRecord(body) || typeof body.srcdoc !== "string" || !isRecord(body.can)) throw new IncompletePage("the app's page did not arrive whole.");
    return body as unknown as AppDocument;
  },
});

export interface ShownAppPage {
  page: AppDocument | null;
  failure: AppFetchFailure | undefined;
  askAgain(): Promise<void>;
}

export function useAppPage(wanted: WantedAppPage | null): ShownAppPage {
  const { value, whyFailed, askAgain } = useRead(wanted && pageOf(wanted));
  return { page: value, failure: whyFailed ? failureOf(whyFailed) : undefined, askAgain };
}

export interface AppRpcRefusal {
  status: number;
  error: JsonRpcError;
  signIn?: { server: string };
  blocked?: { reason: AppBlockedReason; text?: string };
}

export type AppRpcOutcome = { ok: true; result: unknown } | ({ ok: false } & AppRpcRefusal);

export const OFFLINE_ERROR: JsonRpcError = { code: RPC_HOST_REFUSED, message: "offline" };

function rpcRefusal(error: unknown): AppRpcRefusal {
  if (!(error instanceof ApiError)) return { status: 0, error: OFFLINE_ERROR };
  const body = isRecord(error.body) ? error.body : {};
  const given = isRecord(body.error) ? body.error : null;
  const code = given && typeof given.code === "number" && Number.isInteger(given.code) ? given.code : RPC_HOST_REFUSED;
  const refusal: AppRpcRefusal = { status: error.status, error: { code, message: error.message || "the app's server refused this." } };
  if (isRecord(body.signIn) && typeof body.signIn.server === "string") refusal.signIn = { server: body.signIn.server };
  if (isRecord(body.blocked) && typeof body.blocked.reason === "string") {
    refusal.blocked = { reason: body.blocked.reason as AppBlockedReason, ...(typeof body.blocked.text === "string" ? { text: body.blocked.text } : {}) };
  } else if (error.status === 410) {
    refusal.blocked = { reason: "server-removed" };
  }
  return refusal;
}

export async function callAppRpc(args: {
  botId: string;
  threadId: string;
  messageId: string;
  method: AppRpcMethod;
  params: Record<string, unknown>;
}): Promise<AppRpcOutcome> {
  try {
    const result = await api<unknown>(appActionPath(args.botId, args.messageId, "rpc"), {
      method: "POST",
      body: JSON.stringify({ threadId: args.threadId, method: args.method, params: args.params }),
    });
    return { ok: true, result };
  } catch (error) {
    return { ok: false, ...rpcRefusal(error) };
  }
}

export async function postAppContext(args: { botId: string; threadId: string; messageId: string; update: AppContextUpdate }): Promise<void> {
  await api(appActionPath(args.botId, args.messageId, "context"), {
    method: "POST",
    body: JSON.stringify({ threadId: args.threadId, ...args.update }),
  });
}

export async function sendAppMessage(args: { botId: string; threadId: string; messageId: string; text: string; sendId: string }): Promise<void> {
  try {
    await api(`/api/bots/${encodeURIComponent(args.botId)}/messages`, {
      method: "POST",
      body: JSON.stringify({ threadId: args.threadId, sendId: args.sendId, appMessage: { messageId: args.messageId, text: args.text } }),
    });
  } catch (error) {
    throw error instanceof ApiError ? new Error(error.message) : new Error(OFFLINE_ERROR.message);
  }
}
