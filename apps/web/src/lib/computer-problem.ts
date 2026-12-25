import type { LocaleKey } from "@/locales";

export type ComputerFix = "replace" | "retry" | "settings";

export interface ComputerProblem {
  line: LocaleKey;
  fix: ComputerFix;
  keepsFiles: boolean;
}

export interface ComputerProblemInput {
  phase: string;
  failed: boolean;
  vps?: { configured?: boolean; managed?: boolean; container?: string; daemonUp?: boolean; keepsFiles?: boolean; teamComputer?: unknown } | null;
}

export function computerProblem({ phase, failed, vps }: ComputerProblemInput): ComputerProblem | null {
  const keepsFiles = vps?.keepsFiles !== false;
  if (phase === "vps-incompatible") {
    if (vps?.managed === false) return { line: "computer.problem.notOurs", fix: "settings", keepsFiles };
    // a team's shared computer is replaced from the Team map, never from one bot's tab
    return { line: "botPanel.screen.updateReady", fix: vps?.teamComputer ? "settings" : "replace", keepsFiles };
  }
  if (!failed) return null;
  if (phase === "error" && vps?.configured && vps.daemonUp === false) return { line: "computer.problem.unreachable", fix: "retry", keepsFiles };
  if (phase === "error" || phase === "vm-unavailable" || phase === "starting") return { line: "computer.problem.failed", fix: "retry", keepsFiles };
  return null;
}
