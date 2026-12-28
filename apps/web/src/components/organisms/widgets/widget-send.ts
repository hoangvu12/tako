import { api } from "@/state/store";
import type { WidgetOther, WidgetValues } from "../../../../../../packages/shared/widget";
import { friendlyError } from "@/lib/plain-error";

export interface WidgetPress {
  botId: string;
  threadId?: string;
  messageId: string;
  ref: string;
  rev: number;
  values?: WidgetValues;
  other?: WidgetOther;
  sendId: string;
}

type ServerSaidNo = { ok: false; refused: true; error?: string };
type NoAnswerCame = { ok: false; refused: false; error?: undefined };
export type WidgetSendResult = { ok: true } | ServerSaidNo | NoAnswerCame;

export async function sendWidgetAction(press: WidgetPress): Promise<WidgetSendResult> {
  try {
    await api(`/api/bots/${press.botId}/messages`, {
      method: "POST",
      body: JSON.stringify({
        threadId: press.threadId,
        sendId: press.sendId,
        widgetAction: { messageId: press.messageId, ref: press.ref, rev: press.rev, ...(press.values ? { values: press.values } : {}), ...(press.other ? { other: press.other } : {}) },
      }),
    });
    return { ok: true };
  } catch (error) {
    if (typeof (error as { status?: unknown } | null)?.status !== "number") return { ok: false, refused: false };
    return { ok: false, refused: true, ...(error instanceof Error && error.message ? { error: friendlyError(error) } : {}) };
  }
}
