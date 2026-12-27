import { parseVersionTriple } from "../drivers/acp/version-probe.ts";
import { codexBlocksWhenHookFails } from "../drivers/codex-steps.ts";

export function stepsGoUnasked(driverKind: string, version: string | null | undefined): boolean {
  if (driverKind === "antigravityAgent") return true;
  if (driverKind === "codex") return !codexBlocksWhenHookFails(version);
  if (driverKind === "opencodeGo") return (parseVersionTriple(version ?? "")?.[0] ?? 1) < 2;
  return false;
}
