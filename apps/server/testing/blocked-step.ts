import { ASK_ABOUT_BLOCKED_STEP_TOOL } from "../drivers/agents-blocked-step-tool.ts";

export const BLOCK_ID = 'block "(\\w+)"';

export const blockIn = (text: string): string => new RegExp(BLOCK_ID).exec(text)?.[1] ?? `no block in: ${text}`;

export const asksAndRepeats = <Step extends object>(step: Step) => [
  { tool: ASK_ABOUT_BLOCKED_STEP_TOOL, arguments: { block: "{{block}}" } },
  { ...step, anyOutcome: true },
];

export const blockedThenAsked = <Step extends { tool: string }>(step: Step) => [
  { ...step, anyOutcome: true, capture: { block: BLOCK_ID } },
  ...asksAndRepeats(step),
];
