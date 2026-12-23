import { Bot as BotGlyph, Loader2 } from "../icons";
import { botDms, type BotDm } from "@/lib/bot-dms";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { BotAvatar } from "./Avatar";
import { ChildThreads, type SwitcherMenu } from "./ChildThreads";
import { Card } from "./ListRows";
import { MENU_LABEL } from "./menu-recipe";
import { useOpenDm } from "./right-side/use-open-dm";
import { stampClock, threadUpdatedLabel, useRelativeNow } from "./SidebarThreadRow";

const FACE = 16;

function BotDmRow({ bot, dm, now, menu }: { bot: Bot; dm: BotDm; now: number; menu?: SwitcherMenu }) {
  const { state } = useStore();
  const openDm = useOpenDm();
  const peer = state.bots.find((candidate) => candidate.id === dm.withBot.botId);
  return (
    <>
      <div data-bot-dm={dm.withBot.botId} className="flex min-h-[34px] items-center rounded-[10px] hover:bg-ink/[0.06] has-[:focus-visible]:bg-ink/[0.06]">
        <button type="button" role={menu ? "menuitem" : undefined}
          onClick={() => {
            openDm({ botId: bot.id, withBotId: dm.withBot.botId });
            menu?.onOpened();
          }}
          className="flex min-h-[34px] min-w-0 flex-1 items-center gap-2 rounded-[10px] py-1 ps-2 pe-1 text-left text-[13px] leading-[18px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-focus touch:min-h-11">
          <span className="flex size-4 shrink-0 items-center justify-center text-ink-tertiary">
            {peer ? <BotAvatar bot={peer} size={FACE} label="" apartFromBot /> : <BotGlyph size={14} aria-hidden="true" />}
          </span>
          <span dir="auto" className="min-w-0 flex-1 truncate">{dm.withBot.name}</span>
          {!dm.working && <time className="shrink-0 text-[12px] leading-4 text-ink-tertiary">{threadUpdatedLabel(dm.at, stampClock(dm.at, now) ?? now)}</time>}
        </button>
        <span className="flex size-7 shrink-0 items-center justify-center">
          {dm.working && <Loader2 size={12} aria-label={t("ambient.status.working")} className="animate-spin text-success" />}
        </span>
      </div>
      <ChildThreads parents={dm.threads.map((thread) => thread.threadId)} level={`dm:${dm.withBot.botId}`} unnamedBotIds={[bot.id, dm.withBot.botId]} menu={menu} />
    </>
  );
}

/** One row for each bot this one has talked with, whatever number of conversations the two have had. */
export function BotDmRows({ bot, menu }: { bot: Bot; menu?: SwitcherMenu }) {
  const { state } = useStore();
  const now = useRelativeNow();
  const dms = botDms(state.bots, bot.id);
  if (!dms.length) return null;
  return (
    <div role="group" data-bot-dms="" aria-label={t("chats.withBots")} className="flex flex-col gap-0.5">
      {menu && <div className={MENU_LABEL}>{t("chats.withBots")}</div>}
      {dms.map((dm) => <BotDmRow key={dm.withBot.botId} bot={bot} dm={dm} now={now} menu={menu} />)}
    </div>
  );
}

export function BotDmsCard({ bot }: { bot: Bot }) {
  const { state } = useStore();
  if (!botDms(state.bots, bot.id).length) return null;
  return <Card label={t("chats.withBots")} anchor="bot-dms"><BotDmRows bot={bot} /></Card>;
}
