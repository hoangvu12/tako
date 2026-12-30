import { Bot as BotGlyph } from "@/icons";
import { botDms, type BotDm } from "@/lib/bot-dms";
import { t } from "@/lib/i18n";
import { workTree } from "@/lib/started-work";
import { useStore, type Bot } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { Spinner } from "@/components/atoms/Spinner";
import { BotAvatar } from "@/components/atoms/Avatar";
import { ChildThreads, type SwitcherMenu } from "@/components/organisms/chat/ChildThreads";
import { Card } from "@/components/molecules/RowGroup";
import { stampClock, threadUpdatedLabel } from "@/lib/thread-times";
import { useRelativeNow } from "@/lib/use-relative-now";
import { HEADING } from "@/components/molecules/popup-look";
import { smallRowsCls } from "@/components/molecules/Row";

const FACE = 16;

function BotDmRow({ bot, dm, now, menu }: { bot: Bot; dm: BotDm; now: number; menu?: SwitcherMenu }) {
  const { state, dispatch } = useStore();
  const peer = state.bots.find((candidate) => candidate.id === dm.withBot.botId);
  return (
    <>
      <div data-bot-dm={dm.withBot.botId} className="flex min-h-[34px] items-center rounded-field hover:bg-ink/[0.06] has-[:focus-visible]:bg-ink/[0.06]">
        <Pressable role={menu ? "menuitem" : undefined}
          onClick={() => {
            dispatch({ type: "openDm", botId: bot.id, withBotId: dm.withBot.botId });
            menu?.onOpened();
          }} className="flex min-h-[34px] min-w-0 flex-1 items-center gap-2 rounded-square py-1 ps-2 pe-1 text-start text-label text-ink touch:min-h-11">
          <span className="flex size-4 shrink-0 items-center justify-center text-ink-tertiary">
            {peer ? <BotAvatar bot={peer} size={FACE} label="" animated={false} apartFromBot /> : <BotGlyph size={14} aria-hidden="true" />}
          </span>
          <span dir="auto" className="min-w-0 flex-1 truncate">{dm.withBot.name}</span>
          {!dm.working && <time className="shrink-0 text-small text-ink-tertiary">{threadUpdatedLabel(dm.at, stampClock(dm.at, now) ?? now)}</time>}
        </Pressable>
        <span className="flex size-7 shrink-0 items-center justify-center touch:size-11">
          {dm.working && <span className="flex text-success"><Spinner size="note" label={t("ambient.status.working")} /></span>}
        </span>
      </div>
      <ChildThreads openId={bot.threadId} started={workTree(state.bots, dm.threads.filter((thread) => thread.botId === bot.id).map((thread) => thread.threadId))} level={`dm:${dm.withBot.botId}`} unnamedBotIds={[bot.id]} menu={menu} />
    </>
  );
}

export function BotDmRows({ bot, menu }: { bot: Bot; menu?: SwitcherMenu }) {
  const { state } = useStore();
  const now = useRelativeNow();
  const dms = botDms(state.bots, bot.id);
  if (!dms.length) return null;
  return (
    <div role="group" data-bot-dms="" aria-label={t("chats.withBots")} className="flex flex-col gap-0.5">
      {menu && <div className={HEADING}>{t("chats.withBots")}</div>}
      {dms.map((dm) => <BotDmRow key={dm.withBot.botId} bot={bot} dm={dm} now={now} menu={menu} />)}
    </div>
  );
}

export function BotDmsCard({ bot }: { bot: Bot }) {
  const { state } = useStore();
  if (!botDms(state.bots, bot.id).length) return null;
  return <Card label={t("chats.withBots")} anchor="bot-dms"><div className={smallRowsCls}><BotDmRows bot={bot} /></div></Card>;
}
