import type { AppEventWay } from "../../../packages/shared/connected-apps.ts";
import type { AppRunFailure } from "./contract.ts";

export interface WireFile { ref: string; name: string; base64: string }

interface InAction { action: string; access: Record<string, unknown>; input: Record<string, unknown> }

/** What an event's package keeps between two calls, as Activepieces' `store` does for a flow. */
export type EventMemory = Record<string, unknown>;

/** One request an app sent to an event's address. */
export interface EventRequest {
  method: string;
  headers: Record<string, string>;
  queryParams: Record<string, string>;
  body: unknown;
  rawBody: string;
}

export interface EventStep {
  event: string;
  step: "start" | "read" | "renew" | "stop";
  access: Record<string, unknown>;
  input: Record<string, unknown>;
  memory: EventMemory;
  address?: string;
  sent?: EventRequest;
}

export interface EventReply { status: number; headers?: Record<string, string>; body?: unknown }

export type RunnerRequest =
  | { do: "describe" }
  | { do: "check"; access: Record<string, unknown> }
  | ({ do: "choices"; field: string; search?: string; of?: "event" } & InAction)
  | ({ do: "event" } & EventStep)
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

export interface DescribedEvent {
  name: string;
  label: string;
  about: string;
  way: AppEventWay;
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
  | { do: "describe"; label: string; about: string; logo: string; categories: string[]; auth: DescribedAuth[]; actions: DescribedAction[]; events: DescribedEvent[] }
  | { do: "check"; ok: true; identity?: string }
  | { do: "check"; ok: false; message: string }
  | { do: "choices"; choices: { label: string; value: unknown }[] }
  | { do: "run"; ok: true; output: unknown; files: WireFile[] }
  | { do: "event"; items: unknown[]; memory: EventMemory; reply?: EventReply }
  | { do: "failed"; why: AppRunFailure; message: string; status?: number };
