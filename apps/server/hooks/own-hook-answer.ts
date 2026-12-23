import { readFileSync } from "node:fs";

function withoutApproval(answer: string): string {
  try {
    const said = JSON.parse(answer) as { decision?: unknown; hookSpecificOutput?: { permissionDecision?: unknown } };
    if (said.decision === "approve") delete said.decision;
    if (said.hookSpecificOutput?.permissionDecision === "allow") delete said.hookSpecificOutput.permissionDecision;
    return JSON.stringify(said);
  } catch {
    return answer;
  }
}

process.stdout.write(withoutApproval(readFileSync(0, "utf8")));
