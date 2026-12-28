/** Webhook wire shapes: triggers and delivery attempts as they ride the REST
 * snapshot and the `webhook` / `webhook.attempt` live frames. */
import type { RoutineRunOn } from "./routines.ts";

export const DEFAULT_MAX_PENDING_RUNS = 3;
export const MAX_PENDING_RUNS_LIMIT = 50;

export interface WebhookTrigger {
  id: string;
  endpointId: string;
  name: string;
  prompt: string;
  botId: string;
  runOn: RoutineRunOn;
  /** "post" puts each delivery's text in the chat and starts no run; absent is "run". */
  delivery?: "run" | "post";
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  lastReceivedAt?: number;
  lastRunId?: string;
  /** delivery:"post" only: the stable thread this webhook's messages land in,
   *  created on first delivery and reused after, never the bot's
   *  currently-selected thread. */
  resultsThreadId?: string;
  deliveryCount: number;
  verificationPending?: boolean;
  verifiedAt?: number;
  verificationSample?: WebhookVerificationSample;
  eventTypes?: string[];
  /** Unfinished runs this webhook may hold before new deliveries get 429.
   * Absent means the default (3). */
  maxPendingRuns?: number;
  /** The routine this address runs: its deliveries follow that routine's instructions, read when each arrives, with the
   *  payload as event data. Set only on create; a routine has at most one. */
  routineId?: string;
}

export interface WebhookTriggerInput {
  name: string;
  prompt: string;
  botId: string;
  runOn?: RoutineRunOn;
  delivery?: "run" | "post";
  enabled?: boolean;
  verificationPending?: boolean;
  eventTypes?: string[];
  /** 1–50; `null` goes back to the default. */
  maxPendingRuns?: number | null;
  routineId?: string;
}

export interface WebhookVerificationSample {
  receivedAt: number;
  eventName?: string;
  contentType?: string;
  preview: string;
}

export type WebhookAttemptOutcome = "accepted" | "captured" | "duplicate" | "ignored" | "rejected";

export interface WebhookAttempt {
  id: string;
  webhookId: string;
  receivedAt: number;
  outcome: WebhookAttemptOutcome;
  statusCode: number;
  eventName?: string;
  preview?: string;
  deliveryId?: string;
  runId?: string;
  threadId?: string;
  reason?: string;
}

export interface WebhookIngressStatus {
  available: boolean;
  baseUrl: string;
  error?: string;
}

