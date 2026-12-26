import type { RuntimeEvent } from "../contracts.ts";
import { failureOf } from "../../../packages/shared/usage-signals.ts";
import { classifyError } from "./retry.ts";

export const PROVIDER_FAILURE_HOLD_MS = 10 * 60_000;

const NOT_FOR_BACKUP: ReadonlySet<string> = new Set(["quota", "interrupted", "provider_safety"]);
const OWN_FIX: ReadonlySet<string> = new Set(["context", "refused", "tool"]);

export function providerFailure(cause: string | undefined, stopReason?: string | null): boolean {
  if (!cause || stopReason === "tool_error" || stopReason === "provider_safety" || stopReason === "cancelled" || stopReason === "interrupted") return false;
  if (NOT_FOR_BACKUP.has(classifyError({ text: cause }).reason)) return false;
  return !OWN_FIX.has(failureOf(cause).reason);
}

export function turnActed(event: RuntimeEvent): boolean {
  switch (event.type) {
    case "content.delta":
      return event.streamKind === "assistant_text" && Boolean(event.delta);
    case "item.started":
      return event.itemType === "tool";
    case "item.completed":
      return (event.itemType === "assistant_text" && !event.synthetic && Boolean(event.text?.trim())) || event.itemType === "assistant_image" || event.itemType === "tool";
    case "request.opened":
      return true;
    default:
      return false;
  }
}
