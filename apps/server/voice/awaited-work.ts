import type { Message } from "../store.ts";
import type { Call } from "./running-call.ts";

export function follow(call: Call, requestId: string): void {
  call.pendingCall.add(requestId);
  call.followedRequests.add(requestId);
}

export function trackDrain(call: Call, message: Message): void {
  if (message.role !== "user" || message.kind !== "text" || !message.queueId) {
    call.drainBatch = null;
    return;
  }
  call.drainBatch ??= [];
  call.drainBatch.push(message.id);
  call.batches.set(message.id, call.drainBatch);
  if (call.batches.size > 200) call.batches.delete(call.batches.keys().next().value!);
}

export function stopAwaiting(call: Call, request: string | undefined): void {
  if (request === undefined || call.claimNextTerminal) call.pendingCall.clear();
  call.claimNextTerminal = false;
}

export function beginWork(call: Call, now: number): void {
  call.workStartedAt = now;
  call.workSteps = 0;
  call.lastStep = null;
  call.lastStepAt = now;
  call.lastStatusAt = now;
}
