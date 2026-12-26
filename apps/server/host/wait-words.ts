import { serverLine } from "../server-lines.ts";
import type { SteerQueueReason } from "../../../packages/shared/wire.ts";

export function queuedWords(language: string | undefined, reason: SteerQueueReason | undefined): string | undefined {
  if (!reason) return undefined;
  return serverLine(language, reason === "home-offline" ? "server.queued.homeOffline" : "server.queued.capacity");
}
