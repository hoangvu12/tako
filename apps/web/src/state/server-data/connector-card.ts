import { useMemo } from "react";

import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { sendTo } from "./changes";

export interface ConnectorCardSends {
  isConnected(): Promise<boolean>;
  authorize(): Promise<string | null>;
  resume(): Promise<void>;
  dismiss(): Promise<void>;
}

export function useConnectorCardSends(botId: string, threadId: string, messageId: string): ConnectorCardSends {
  return useMemo(() => {
    const card = `/api/bots/${encodeURIComponent(botId)}/connector-cards/${encodeURIComponent(messageId)}`;
    const send = <Reply>(what: "authorize" | "resume" | "dismiss") => sendTo<Reply>(THIS_DEVICE, { path: `${card}/${what}`, method: "POST", body: { threadId } });
    return {
      isConnected: async () => Boolean((await apiOf(THIS_DEVICE)<{ connected?: boolean }>(`${card}/status?threadId=${encodeURIComponent(threadId)}`)).connected),
      authorize: async () => (await send<{ url?: string }>("authorize")).url ?? null,
      resume: () => send("resume"),
      dismiss: () => send("dismiss"),
    };
  }, [botId, threadId, messageId]);
}
