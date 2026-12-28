import { ASK_USER_TOOL } from "../../../packages/shared/ask-question.ts";

export const PI_STEP_TITLE = "tako:step";
export const PI_STEP_REFUSED = "This step was not allowed, so it did not run. Do not try it another way, unless a note from Tako beside this says you may.";

const LOOKS = new Set(["read", "grep", "find", "ls", "tool_search"]);
/** Pi 1.12: codemode scripts have no files, network or shell, and each tool they call raises its own `tool_call`:
 * https://github.com/earendil-works/pi/blob/v1.12.0/packages/coding-agent/docs/codemode.md
 * https://github.com/earendil-works/pi/blob/v1.12.0/packages/coding-agent/docs/extensions.md */
const ASKS_THROUGH_ITS_CALLS = "codemode";

export function piStepAsks(tool: string): boolean {
  return !LOOKS.has(tool) && tool !== ASKS_THROUGH_ITS_CALLS && tool !== ASK_USER_TOOL;
}
