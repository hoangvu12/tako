// MCP elicitation through Claude Code's stream-json control protocol (2.1.317). When an MCP server asks the
// person something during a tool call, the CLI writes {type:"control_request", request:{subtype:"elicitation"}}
// and waits for a control_response on stdin; a control_cancel_request withdraws the question (the server gave up).
// Unanswered, the tool call failed "No response to elicitation prompt within the allowed time". A plain confirmation
// becomes an approval card; a form with fields or a link to open is declined at once with a note in the chat.
import type { RuntimeEvent } from "../../../packages/shared/runtime-events.ts";
import type { ProviderAdapter, RequestOutcome } from "../contracts.ts";
import { refusalNote } from "./refusal-note.ts";

type Body<T> = T extends unknown ? Omit<T, "threadId" | "turnId" | "provider" | "providerInstanceId" | "createdAt" | "eventId"> : never;
type ElicitationEvent = Body<Extract<RuntimeEvent, { type: "request.opened" | "request.resolved" | "runtime.notice" }>>;

const CARD_PREFIX = "elicitation:";
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function claudeElicitations(write: (frame: unknown) => Promise<boolean>, emit: (event: ElicitationEvent) => void) {
  const pending = new Set<string>();
  const sending = new Map<string, boolean>();
  const reply = (id: string, response: Record<string, unknown>) =>
    write({ type: "control_response", response: { subtype: "success", request_id: id, response } });
  const resolved = (id: string, behavior: "allow" | "deny", source: "user" | "timeout" | "system") =>
    emit({ type: "request.resolved", requestId: CARD_PREFIX + id, behavior, source });
  return {
    frame(o: any): boolean {
      if (o?.type === "control_cancel_request") {
        if (typeof o.request_id !== "string") return false;
        if (sending.has(o.request_id)) {
          if (!sending.get(o.request_id)) resolved(o.request_id, "deny", "timeout");
          sending.set(o.request_id, true);
          return true;
        }
        if (!pending.delete(o.request_id)) return false;
        resolved(o.request_id, "deny", "timeout");
        return true;
      }
      if (o?.type !== "control_request" || o.request?.subtype !== "elicitation" || typeof o.request_id !== "string") return false;
      const id: string = o.request_id;
      const r = o.request;
      const serverName = text(r.mcp_server_name);
      const server = text(r.display_name) || serverName || "An MCP server";
      const message = text(r.message);
      const properties = r.requested_schema?.properties;
      const required = r.requested_schema?.required;
      // A required name with no declared property still needs a value the card can't collect.
      const fields = new Set([
        ...(properties && typeof properties === "object" ? Object.keys(properties) : []),
        ...(Array.isArray(required) ? required.filter((name: unknown) => typeof name === "string") : []),
      ]).size;
      if (r.mode === "url" || fields > 0) {
        void reply(id, { action: "decline" });
        const url = text(r.url);
        emit({
          type: "runtime.notice",
          message: r.mode === "url"
            ? `${server} needs you to open a link${/^https:\/\//i.test(url) ? `: ${url}` : ""}. Open it yourself, then ask the bot to try again.`
            : `${server} asked for ${fields === 1 ? "a detail" : `${fields} details`}${message ? ` ("${message}")` : ""} that can't be filled in here yet, so it was skipped.`,
        });
        return true;
      }
      pending.add(id);
      emit({
        type: "request.opened",
        requestId: CARD_PREFIX + id,
        requestType: "permission",
        tool: serverName ? `mcp__${serverName}` : "mcp",
        summary: message ? `${server}: ${message}` : `${server} asks to continue`,
        serverAsksPerson: true,
      });
      return true;
    },
    async answer(requestId: string, behavior: "allow" | "deny" | "answer"): Promise<"sent" | "failed" | false> {
      const id = requestId.startsWith(CARD_PREFIX) ? requestId.slice(CARD_PREFIX.length) : "";
      if (!pending.delete(id)) return false;
      sending.set(id, false);
      const delivered = await reply(id, behavior === "allow" ? { action: "accept", content: {} } : { action: "decline" });
      const cancelled = sending.get(id);
      sending.delete(id);
      if (cancelled) return "failed";
      if (!delivered) {
        resolved(id, "deny", "system");
        return "failed";
      }
      resolved(id, behavior === "allow" ? "allow" : "deny", "user");
      return "sent";
    },
    close(): void {
      for (const id of pending) resolved(id, "deny", "system");
      pending.clear();
      for (const [id, withdrawn] of sending) {
        if (withdrawn) continue;
        resolved(id, "deny", "system");
        sending.set(id, true);
      }
    },
  };
}

export async function answerElicitation(
  elicit: ReturnType<typeof claudeElicitations> | undefined,
  requestId: string,
  { behavior, message, byTako }: Parameters<ProviderAdapter["respondToRequest"]>[2],
  tellModel: (note: string) => void,
): Promise<RequestOutcome | undefined> {
  const answered = await elicit?.answer(requestId, behavior);
  if (!answered) return undefined;
  if (answered === "failed") return "unavailable";
  if (behavior === "allow") return "allowed-once";
  if (behavior === "deny" && byTako && message) tellModel(refusalNote(message));
  return "rejected";
}
