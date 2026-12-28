import type { LocaleKey } from "@/locales";

export type ComputerFix = "replace" | "retry" | "settings";

export interface ComputerProblem {
  line: LocaleKey;
  fix: ComputerFix;
}

export interface ComputerProblemInput {
  phase: string;
  failed: boolean;
  vps?: { configured?: boolean; managed?: boolean; container?: string; daemonUp?: boolean; sharedComputer?: unknown } | null;
}

export function computerProblem({ phase, failed, vps }: ComputerProblemInput): ComputerProblem | null {
  if (phase === "vps-incompatible") {
    if (vps?.managed === false) return { line: "computer.problem.notOurs", fix: "settings" };
    return { line: "botPanel.screen.updateReady", fix: vps?.sharedComputer ? "settings" : "replace" };
  }
  if (!failed) return null;
  if (phase === "error" && vps?.configured && vps.daemonUp === false) return { line: "computer.problem.unreachable", fix: "retry" };
  if (phase === "error" || phase === "starting") return { line: "computer.problem.failed", fix: "retry" };
  return null;
}
