import type { RuntimeEvent } from "../contracts.ts";

const THINKING_FRAME_MS = 1_000;

const keepsStatusLine = (event: RuntimeEvent) => event.type === "item.updated";

export function createRuntimeFrames() {
  const thinkingSentAt = new Map<string, number>();

  const thinkingFrame = (event: Extract<RuntimeEvent, { type: "content.delta" }>): RuntimeEvent | null => {
    const now = performance.now();
    const sentAt = thinkingSentAt.get(event.threadId);
    if (sentAt !== undefined && now - sentAt < THINKING_FRAME_MS) return null;
    thinkingSentAt.set(event.threadId, now);
    return { ...event, delta: "" };
  };

  return {
    frameForPages(event: RuntimeEvent): RuntimeEvent | null {
      if (event.type === "content.delta" && event.streamKind === "reasoning_text") return thinkingFrame(event);
      if (!keepsStatusLine(event)) thinkingSentAt.delete(event.threadId);
      if (event.type === "item.started") return { ...event, input: undefined, summary: undefined, step: undefined };
      if (event.type === "item.completed" && event.itemType === "tool") return { ...event, output: undefined };
      // Exact executable input is internal; the bus's persistence redactor does not scrub the live event.
      if (event.type === "request.opened") return { ...event, command: undefined, commandLine: undefined, reads: undefined, input: undefined };
      return event;
    },
    forget(threadId: string): void {
      thinkingSentAt.delete(threadId);
    },
  };
}
