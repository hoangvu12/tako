import { BotDm, DmFaces } from "@/components/organisms/chat/BotDm";
import { t } from "@/lib/i18n";
import { dmTab, type OpenedDm } from "@/state/bot-dm";
import { useStore } from "@/state/store";
import { BackGlyph, RoundButton } from "./RoundButton";

export function DmScreen({ dm, onBack, onMessage }: { dm: OpenedDm; onBack: () => void; onMessage: (botId: string) => void }) {
  const { state } = useStore();
  const { botId, withBotId, name } = dmTab(state.bots, dm.botId, dm.withBotId);
  return (
    <div data-mobile-dm="" className="relative flex h-full flex-col bg-app pt-[calc(var(--m-safe-top)+52px)]">
      <BotDm key={`${botId}/${withBotId}`} botId={botId} withBotId={withBotId} at={dm.at} openRequestId={dm.openRequestId} onMessage={onMessage} />
      <nav aria-label={name} className="pointer-events-none absolute inset-x-0 top-0 z-30 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-[var(--m-safe-top)]">
        <RoundButton floating label={t("mobile.chat.back")} onClick={onBack} className="pointer-events-auto">
          <BackGlyph size={22} strokeWidth={2} />
        </RoundButton>
        <div className="flex h-11 min-w-0 max-w-[calc(100vw-136px)] items-center gap-2 text-ink">
          <DmFaces botId={botId} withBotId={withBotId} size={24} />
          <span dir="auto" className="min-w-0 truncate text-[17px] font-medium">{name}</span>
        </div>
        <span aria-hidden="true" />
      </nav>
    </div>
  );
}
