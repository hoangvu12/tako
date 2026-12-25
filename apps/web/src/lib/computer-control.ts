import type { ComputerHelpRef } from "../../../../packages/shared/wire";

export type ComputerControlAction = "take" | "release";

const HELP_PLACES = new Set(["browser", "local", "vm", "cloud"]);

export function parseComputerHelp(value: unknown): ComputerHelpRef | null {
  const ref = value as Partial<Record<keyof ComputerHelpRef, unknown>> | null;
  if (!ref || typeof ref !== "object") return null;
  const { botId, threadId, messageId, site, place, check } = ref;
  return typeof botId === "string" && typeof threadId === "string" && typeof messageId === "string" &&
    typeof site === "string" && typeof place === "string" && HELP_PLACES.has(place)
    ? { botId, threadId, messageId, site, place: place as ComputerHelpRef["place"], ...(check === true ? { check } : {}) } : null;
}
