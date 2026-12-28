import type { Bot } from "@/state/store";
import { THIS_DEVICE } from "@/lib/device-facts";
import { sendTo } from "./changes";

export const restoreBot = async (botId: string): Promise<Bot> =>
  (await sendTo<{ bot: Bot }>(THIS_DEVICE, { path: `/api/bots/${encodeURIComponent(botId)}`, method: "PATCH", body: { hidden: false } })).bot;
