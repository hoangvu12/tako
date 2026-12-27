import { askInputSummary } from "../tool-summary.ts";
import { shellRequest } from "./permission-command.ts";
import { PI_STEP_TITLE } from "./pi-step.ts";

const SHELLS = new Set(["bash", "powershell"]);
const FILE_CHANGES = new Set(["edit", "write"]);

export type PiStepRequest = { tool: string; summary: string; input: unknown } & ReturnType<typeof shellRequest>;

export function piStepRequest(frame: Record<string, unknown>, cwd: string | undefined): PiStepRequest | undefined {
  if (frame.method !== "confirm" || frame.title !== PI_STEP_TITLE || typeof frame.message !== "string") return undefined;
  const step = JSON.parse(frame.message) as { tool: string; input?: { command?: unknown; path?: unknown } };
  const fileChange = FILE_CHANGES.has(step.tool), shell = SHELLS.has(step.tool);
  return {
    tool: shell ? "shell" : fileChange ? "edit" : step.tool,
    summary: (fileChange && typeof step.input?.path === "string" ? step.input.path : askInputSummary(step.input)) ?? step.tool,
    input: step.input,
    ...shellRequest(shell ? step.input?.command : undefined, cwd),
  };
}
