import { failedTurnCause } from "../../packages/shared/failed-turn.ts";
import type { PlaceState } from "../../packages/shared/place-view.ts";
import type { WireMessage } from "../../packages/shared/wire.ts";

export const RESOLVE_SCAN = 50;

export function computerFixesPlace(state: PlaceState): boolean {
  return state === "place-failed" || state === "vps" || (state.startsWith("cc-") && state !== "cc-needs-key" && state !== "cc-sign-in" && state !== "cc-tools-off" && state !== "cc-cannot");
}

export function computerFailuresToResolve(messages: readonly WireMessage[], scan = RESOLVE_SCAN): WireMessage[] {
  return messages.slice(-scan).filter((message) => {
    const tool = message.tool;
    return message.kind === "activity" && tool?.place !== undefined && tool.resolvedAt === undefined
      && failedTurnCause(tool.name) !== null && computerFixesPlace(tool.place.state);
  });
}
