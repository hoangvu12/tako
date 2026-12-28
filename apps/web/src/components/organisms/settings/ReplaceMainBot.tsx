import { AnimatePresence } from "motion/react";
import { useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { api, useStore, type Bot } from "@/state/store";
import type { MainBotChoice } from "../../../../../../packages/shared/check-in";
import { RadioGroup, RadioRow } from "@/components/atoms/Radio";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Icon } from "@/components/atoms/icons/Icon";
import { Button } from "@/components/atoms/Button";
import { GrokDialog, listCardCls, rowHintCls, rowTitleCls } from "@/components/molecules/GrokDialog";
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

  return (
    <GrokDialog
      title={t("mainBot.choose")}
      onClose={onClose}
      data-panel-modal="replace-main-bot"
      footer={<>
        {failed && <p role="alert" className="m-0 me-auto ps-2.5 text-[13px] leading-[18px] text-danger">{t("mainBot.failed")}</p>}
        <Button onClick={onClose}>{t("common.cancel")}</Button>
        <Button look="primary" disabled={!choice} busy={saving} onClick={() => void confirm()}>{t("mainBot.confirm")}</Button>
      </>}
    >
      <SearchField value={query} onChange={setQuery} label={t("sidebar.grok.search")} autoFocus className="mb-2" />
      <div className={cn(listCardCls, "overflow-y-auto overscroll-contain [scrollbar-width:thin]")} style={{ height: Math.min(Math.max(others.length, 1), ROWS_IN_VIEW) * ROW_HEIGHT + LIST_PADDING }}>
        <RadioGroup label={t("mainBot.choose")} value={choice?.id ?? null} onValueChange={setPicked}>
          {found.map((bot) => (
            <RadioRow key={bot.id} value={bot.id} className="flex h-10 w-full shrink-0 items-center gap-3 rounded-field px-3 ready:hover:bg-ink/6 data-checked:bg-ink/[0.08]">
              <BotAvatar bot={bot} size={22} animated={false} />
              <span dir="auto" className={cn("min-w-0 flex-1 truncate", rowTitleCls)}>{bot.name}</span>
              <Icon name="check" size={14} className={cn("shrink-0 text-ink", bot.id !== picked && "invisible")} />
            </RadioRow>
          ))}
        </RadioGroup>
        {!found.length && (
          <p className={cn("m-0 flex h-10 items-center px-3", rowHintCls)}>{others.length ? t("sidebar.noMatch", { query: query.trim() }) : t("mainBot.noOthers")}</p>
        )}
      </div>
    </GrokDialog>
  );
}
