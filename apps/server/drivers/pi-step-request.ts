import { resolve } from "node:path";

import { askInputSummary } from "../tool-summary.ts";
import { shellRequest } from "./permission-command.ts";
import { PI_STEP_TITLE } from "./pi-step.ts";

const SHELLS = new Set(["bash", "powershell"]);
const FILE_CHANGES = new Set(["edit", "write"]);

/** https://github.com/earendil-works/pi/blob/v1.12.0/packages/coding-agent/src/utils/paths.ts */
const EXPANDED_BY_PI = /^(?:~(?:$|[\\/])|file:\/\/)/;

export type PiStepRequest = { tool: string; summary: string; input: unknown } & ReturnType<typeof shellRequest>;

export function piStepRequest(frame: Record<string, unknown>, cwd: string | undefined): PiStepRequest | undefined {
  if (frame.method !== "confirm" || frame.title !== PI_STEP_TITLE || typeof frame.message !== "string") return undefined;
  const step = JSON.parse(frame.message) as { tool: string; input?: { command?: unknown; path?: unknown } };
  const fileChange = FILE_CHANGES.has(step.tool), shell = SHELLS.has(step.tool);
  const path = fileChange && typeof step.input?.path === "string" ? step.input.path : undefined;
  return {
    tool: shell ? "shell" : fileChange ? "edit" : step.tool,
    summary: path ?? askInputSummary(step.input) ?? step.tool,
    input: path && cwd && !EXPANDED_BY_PI.test(path) ? { ...step.input, path: resolve(cwd, path) } : step.input,
    ...shellRequest(shell ? step.input?.command : undefined, cwd),
  };
}
