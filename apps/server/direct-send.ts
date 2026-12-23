// What a one-to-one send carries into acceptDirectSend (apps/server/index.ts), and the receipt it answers with.
import type { FollowUp } from "../../packages/shared/follow-up.ts";
import type { LineVia, ResolvedSender, SteerQueueReason } from "../../packages/shared/wire.ts";
import type { DataContext } from "./data-context.ts";
import type { Message } from "./store.ts";
import type { UsageTrigger } from "./usage-ledger.ts";

export interface DirectSendInput {
  botId: string;
  threadId: string;
  text: string;
  sendId?: string;
  replyTo?: Message;
  sender?: ResolvedSender;
  trigger: UsageTrigger;
  via?: LineVia;
  callId?: string;
  dataContext?: DataContext;
  personPresent: boolean;
  app?: { context?: string; fromApp?: Message["fromApp"]; pointed?: Message["pointed"] };
  /** What the message points at with @, checked at send; each turn that reads the line checks them again. */
  refs?: Message["refs"];
  /** Sent while the bot works: steer into the running turn, queue after it, or restart it (packages/shared/follow-up.ts). */
  followUp?: FollowUp;
  /** Bot ids the person picked from the @ list. */
  mentions?: string[];
  relayed?: boolean;
}

export type DirectSendReceipt =
  | { ok: true; threadId: string; message: Message; steered?: true }
  | { ok: true; queued: true; queueId: string; threadId: string; reason?: SteerQueueReason; why?: string };
