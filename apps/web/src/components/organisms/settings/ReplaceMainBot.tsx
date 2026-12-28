import { AnimatePresence } from "motion/react";
import { useState, type KeyboardEvent } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { api, useStore, type Bot } from "@/state/store";
import type { MainBotChoice } from "../../../../../../packages/shared/check-in";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Icon } from "@/components/atoms/icons/Icon";
import { GrokDialog, listCardCls, mdPrimaryCls, mdSecondaryCls, rowHintCls, rowTitleCls } from "@/components/molecules/GrokDialog";
import { SearchField } from "@/components/molecules/SearchField";

const ROW_HEIGHT = 40;
const LIST_PADDING = 8;
const ROWS_IN_VIEW = 7;

const mayReplace = (main: Bot | undefined) => (bot: Bot) =>
  bot.id !== main?.id && !bot.hidden && !bot.sidebarHidden && !bot.movedTo && bot.device?.id === main?.device?.id;

export function ReplaceMainBot({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <AnimatePresence>{open && <ChooseMainBot key="choose" onClose={onClose} />}</AnimatePresence>;
}

function ChooseMainBot({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const [main] = useState(useMainBot());
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const others = state.bots.filter(mayReplace(main));
  const found = others.filter((bot) => bot.name.toLowerCase().includes(query.trim().toLowerCase()));
  const choice = found.find((bot) => bot.id === picked);
  const tabStop = choice ?? found[0];

  const confirm = async () => {
    if (!choice || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      const { botId }: MainBotChoice = await api("/api/main-bot", { method: "PUT", body: JSON.stringify({ botId: choice.id }) });
      if (state.config) dispatch({ type: "configStatus", config: { ...state.config, mainBotId: botId } });
      onClose();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };
  const walk = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step || !tabStop) return;
    event.preventDefault();
    const at = (found.indexOf(tabStop) + step + found.length) % found.length;
    setPicked(found[at]!.id);
    event.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[at]?.focus();
  };

  return (
    <GrokDialog
      title={t("mainBot.choose")}
      onClose={onClose}
      data-panel-modal="replace-main-bot"
      footer={<>
        {failed && <p role="alert" className="m-0 me-auto ps-2.5 text-[13px] leading-[18px] text-danger">{t("mainBot.failed")}</p>}
        <button type="button" className={mdSecondaryCls} onClick={onClose}>{t("common.cancel")}</button>
        <button type="button" className={mdPrimaryCls} disabled={!choice || saving} onClick={() => void confirm()}>{t("mainBot.confirm")}</button>
      </>}
    >
      <SearchField value={query} onChange={setQuery} label={t("sidebar.grok.search")} autoFocus className="mb-2" />
      <div
        role="radiogroup"
        aria-label={t("mainBot.choose")}
        onKeyDown={walk}
        className={cn(listCardCls, "overflow-y-auto overscroll-contain [scrollbar-width:thin]")}
        style={{ height: Math.min(Math.max(others.length, 1), ROWS_IN_VIEW) * ROW_HEIGHT + LIST_PADDING }}
      >
        {found.map((bot) => (
          <button
            key={bot.id}
            type="button"
            role="radio"
            aria-checked={bot.id === picked}
            tabIndex={bot === tabStop ? 0 : -1}
            onClick={() => setPicked(bot.id)}
            className={cn("flex h-10 w-full shrink-0 cursor-pointer items-center gap-3 rounded-[10px] px-3 text-start outline-none hover:bg-ink/6 focus-visible:bg-ink/6", bot.id === picked && "bg-ink/[0.08]")}
          >
            <BotAvatar bot={bot} size={22} animated={false} />
            <span dir="auto" className={cn("min-w-0 flex-1 truncate", rowTitleCls)}>{bot.name}</span>
            <Icon name="check" size={14} className={cn("shrink-0 text-ink", bot.id !== picked && "invisible")} />
          </button>
        ))}
        {!found.length && (
          <p className={cn("m-0 flex h-10 items-center px-3", rowHintCls)}>{others.length ? t("sidebar.noMatch", { query: query.trim() }) : t("mainBot.noOthers")}</p>
        )}
      </div>
    </GrokDialog>
  );
}
