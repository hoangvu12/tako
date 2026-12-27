import type { PermissionRules } from "./permission-rules.ts";
export const PERMISSION_MODES = ["auto", "full", "supervised"] as const;

export type PermissionMode = (typeof PERMISSION_MODES)[number];

export const DEFAULT_PERMISSION_MODE: PermissionMode = "auto";

export const permissionModeOf = (value: unknown): PermissionMode =>
  PERMISSION_MODES.find((mode) => mode === value) ?? DEFAULT_PERMISSION_MODE;

/** The model the second AI runs on for every bot; absent means each bot's own AI account picks a quick one. */
export interface CheckingModelChoice {
  instanceId: string;
  model: string;
}

export interface PermissionSettings {
  mode: PermissionMode;
  checkingModel: CheckingModelChoice | null;
  rules: PermissionRules;
}

export const BOT_APPROVALS = ["settings", "read-only"] as const;

export type BotApprovals = (typeof BOT_APPROVALS)[number];

export const botApprovalsOf = (value: unknown): BotApprovals => (value === "read-only" ? "read-only" : "settings");

export const TURN_MODES = [...PERMISSION_MODES, "read-only"] as const;

export type TurnMode = (typeof TURN_MODES)[number];

export const turnModeOf = (mode: unknown, approvals: unknown): TurnMode =>
  botApprovalsOf(approvals) === "read-only" ? "read-only" : permissionModeOf(mode);

const STRICTEST_FIRST: readonly TurnMode[] = ["read-only", "supervised", "auto", "full"];

export const stricterMode = (one: TurnMode, other: TurnMode): TurnMode =>
  STRICTEST_FIRST.find((mode) => mode === one || mode === other) ?? "read-only";
