import { useRef } from "react";

import { OfflineLine } from "@/components/organisms/app-frame/OfflineDevice";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { FollowUpBody } from "@/components/organisms/routines/FollowUpBody";
import { useWait, type WaitFollowUp } from "@/lib/bot-follow-ups";
import { botAccentScope } from "@/lib/bot-accent";
import { useStore, type Bot } from "@/state/store";
import { SheetPush } from "./SheetPush";

export function FollowUpPage({ id, onClose, closeSheetForChat }: { id: string | null; onClose: () => void; closeSheetForChat?: (bot: Bot) => void }) {
  const { state } = useStore();
  const { wait } = useWait(id);
  const last = useRef<WaitFollowUp | null>(null);
  if (wait) last.current = wait;
  const drawn = wait ?? last.current;
  const bot = state.bots.find((one) => one.id === drawn?.botId);
  if (!drawn || !bot) return null;
  return (
    <OnBotDevice of={bot}>
      <SheetPush open={wait !== undefined} onClose={onClose} title={drawn.name} pageId="follow-up" flush childrenHandleOffline>
        <div {...botAccentScope(bot.color)} data-follow-up-page={drawn.id} className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
          <OfflineLine name={bot.name} />
          <FollowUpBody bot={bot} item={drawn} onOpenChat={() => closeSheetForChat?.(bot)} />
        </div>
      </SheetPush>
    </OnBotDevice>
  );
}
