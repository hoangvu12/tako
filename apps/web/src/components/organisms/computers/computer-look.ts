import { LocalizedPanelError } from "@/lib/computer-messages";
import type { Place } from "@/lib/place";
import { startsNow, type BotComputer } from "@/state/server-data/bot-computer";

type Phase =
  | "checking"
  | "starting"
  | "ready"
  | "vps-unconfigured"
  | "vps-incompatible"
  | "vps-stopped"
  | "local"
  | "auto-unavailable"
  | "browser"
  | "off"
  | "error";

export interface Look { phase: Phase; error: Error | string | null }

export function lookOf(
  place: Place | "off" | undefined,
  computer: BotComputer | null,
  { whyUnread, isDrawn, tookTooLong }: { whyUnread: Error | null; isDrawn: boolean; tookTooLong: boolean },
): Look {
  if (place === "off" || place === "browser" || place === "local") return { phase: place, error: null };
  if (!computer) return whyUnread ? { phase: "error", error: whyUnread } : { phase: "checking", error: null };
  if (place === undefined) return { phase: "auto-unavailable", error: null };
  if (!computer.configured) return { phase: "vps-unconfigured", error: null };
  if (computer.ready) return { phase: "ready", error: null };
  if (computer.updating) return { phase: "starting", error: null };
  if (computer.outdated && computer.container !== "running") return { phase: "vps-stopped", error: null };
  if (computer.managed && computer.container !== "missing" && !computer.imageMatches && !computer.outdated) return { phase: "vps-incompatible", error: computer.problem };
  if (computer.state === "stopped") return { phase: "vps-stopped", error: null };
  if (isDrawn && computer.container === "running") return { phase: "ready", error: null };
  if (startsNow(computer) && !tookTooLong) return { phase: "starting", error: null };
  const canWake = computer.daemonUp && computer.container !== "running";
  return {
    phase: computer.container === "stopped" ? "vps-stopped" : "vps-unconfigured",
    error: canWake ? null : new LocalizedPanelError("computer.err.vpsProblem", computer.problem, "computer.err.vpsNoContainer"),
  };
}
