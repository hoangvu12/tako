import { z } from "zod";

const receiptSchema = z.object({
  webhookId: z.string().min(1).max(200),
  deliveryId: z.string().min(1).max(200),
  runId: z.string().min(1),
  acceptedAt: z.number().finite().nonnegative(),
});
export type EventRunReceipt = z.infer<typeof receiptSchema>;
export const EVENT_RETRY_WINDOW_MS = 7 * 24 * 60 * 60_000;
export const MAX_EVENT_RECEIPTS = 20_000;

export function loadEventReceipts(saved: unknown): EventRunReceipt[] {
  return Array.isArray(saved) ? saved.flatMap((receipt) => {
    const parsed = receiptSchema.safeParse(receipt);
    return parsed.success ? [parsed.data] : [];
  }) : [];
}
