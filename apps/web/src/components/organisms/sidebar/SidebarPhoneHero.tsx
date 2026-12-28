import { Crown, MoreHorizontal } from "@/icons";
import { t } from "@/lib/i18n";
import { markMoves } from "@/tako/director";
import { useStoreRef } from "@/state/store-ref";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Pressable } from "@/components/atoms/Pressable";
import { MenuContextTrigger, MenuTrigger } from "@/components/molecules/Menu";
import { useBotMarkState } from "./mascot-presence";
import { openListedBot } from "./open-listed-bot";
import { useBotRow, type BotRow } from "./use-bot-row";

export function PhoneHero({ botId }: { botId: string }) {
  const row = useBotRow(botId);
  return row && <ShownHero row={row} />;
}

function ShownHero({ row: { bot, selected } }: { row: BotRow }) {
  const { dispatch } = useStoreRef();
  const markState = useBotMarkState(bot);
  return (
    <div className="relative mb-2 flex flex-col items-center pb-2 pt-1">
      <MenuContextTrigger
        payload={bot.id}
        render={<Pressable />}
        data-sidebar-hero={bot.id}
        data-sidebar-bot-row={bot.id}
        aria-current={selected ? "page" : undefined}
        onClick={() => openListedBot(dispatch, bot, selected)}
        className="flex flex-col items-center gap-1.5 rounded-2xl px-6 py-1"
      >
        <span className="relative flex">
          <BotAvatar bot={bot} state={markState} size={88} motion="none" motionKey={0} animated={markMoves(markState)} />
          <span className="absolute -bottom-0.5 -right-0.5 flex rounded-full border-2 border-app bg-raised p-1">
            <Crown size={13} strokeWidth={2.25} className="text-accent" aria-hidden="true" />
          </span>
        </span>
        <span className="text-title font-semibold leading-6 text-ink">{bot.name}</span>
        <span className="text-label leading-4 text-ink-secondary">{t("sidebar.bot.chiefOfStaff")}</span>
      </MenuContextTrigger>
      <MenuTrigger payload={bot.id} data-bot-actions={bot.id} aria-label={t("sidebar.bot.actions", { name: bot.name })} title={t("sidebar.bot.actions", { name: bot.name })}
        className="absolute right-0 top-0 flex size-10 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink"><MoreHorizontal size={16} /></MenuTrigger>
    </div>
  );
}
