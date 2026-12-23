import type { AppRunFailure } from "./contract.ts";

export interface WireFile { ref: string; name: string; base64: string }

interface InAction { action: string; access: Record<string, unknown>; input: Record<string, unknown> }

export type RunnerRequest =
  | { do: "describe" }
  | { do: "check"; access: Record<string, unknown> }
  | ({ do: "choices"; field: string; search?: string } & InAction)
  | ({ do: "run"; raw: boolean; files: WireFile[] } & InAction);

export interface OffLimits { closedPorts: number[]; atNetworks: [address: string, prefixLength: number][] }

export type RunnerInput = RunnerRequest & { offLimits: OffLimits[] };

export interface DescribedAction {
  name: string;
  label: string;
  about: string;
  audience?: "human" | "ai" | "both";
  mark?: "READ" | "SEARCH" | "WRITE" | "DESTRUCTIVE";
  flowOnly: boolean;
  schema: Record<string, unknown>;
}

export interface DescribedAuth {
  type: string;
  help?: string;
  fields: { name: string; label: string; help?: string; type: string; required: boolean; default?: unknown; choices?: { label: string; value: unknown }[] }[];
  authorizeUrl?: string;
  tokenUrl?: string;
  scopes?: string[];
  pkce?: boolean;
  prompt?: string;
  extra?: Record<string, string>;
  authorizationMethod?: "HEADER" | "BODY";
}

export type RunnerAnswer =
  | { do: "describe"; label: string; about: string; logo: string; categories: string[]; auth: DescribedAuth[]; actions: DescribedAction[] }
  | { do: "check"; ok: true; identity?: string }
  | { do: "check"; ok: false; message: string }
  | { do: "choices"; choices: { label: string; value: unknown }[] }
  | { do: "run"; ok: true; output: unknown; files: WireFile[] }
  | { do: "failed"; why: AppRunFailure; message: string; status?: number };
