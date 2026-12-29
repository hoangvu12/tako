import { THIS_DEVICE } from "@/lib/device-facts";
import type { ForwardedPart, ForwardReady } from "../../../../../packages/shared/forwarded";
import { sendTo } from "./changes";

export interface SentBefore {
  threadId: string;
  messageId: string;
  part?: ForwardedPart;
}

export type ForwardTo = (to: { botId: string; threadId: string }, note: string, sendId: string) => Promise<void>;

export function forwarderOf({ threadId, messageId, part }: SentBefore): ForwardTo {
  let ready: ForwardReady | undefined;
  return async (to, note, sendId) => {
    ready ??= await sendTo<ForwardReady>(THIS_DEVICE, {
      path: `/api/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/forward`,
      method: "POST",
      body: part ? { part } : {},
    });
    const { forwarded, attachments, hasPage } = ready;
    await sendTo(THIS_DEVICE, {
      path: `/api/bots/${encodeURIComponent(to.botId)}/messages`,
      method: "POST",
      body: { threadId: to.threadId, text: [note, ...attachments].filter(Boolean).join("\n\n"), forwarded: { ...forwarded, ...(hasPage ? { hasPage } : {}) }, sendId },
    });
  };
}
