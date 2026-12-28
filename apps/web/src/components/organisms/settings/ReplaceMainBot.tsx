import { InDrawer, WindowPresence } from "@/components/molecules/Window";
import { use, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { api, useStore, type Bot } from "@/state/store";
import type { MainBotChoice } from "../../../../../../packages/shared/check-in";
import { RadioGroup, RadioRow } from "@/components/atoms/Radio";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Icon } from "@/components/atoms/icons/Icon";
import { Button } from "@/components/atoms/Button";
import { Dialog } from "@/components/molecules/Dialog";
import { SearchField } from "@/components/molecules/SearchField";
import { Problem } from "@/components/molecules/Problem";

const ROWS_IN_VIEW = 7;

const mayReplace = (main: Bot | undefined) => (bot: Bot) =>
  bot.id !== main?.id && !bot.hidden && !bot.sidebarHidden && !bot.movedTo && bot.device?.id === main?.device?.id;

export function ReplaceMainBot({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <WindowPresence>{open && <ChooseMainBot key="choose" onClose={onClose} />}</WindowPresence>;
}

const RowAvatar = ({ bot }: { bot: Bot }) => <BotAvatar bot={bot} size={use(InDrawer) ? 32 : 22} animated={false} />;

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
    <Dialog
      title={t("mainBot.choose")}
      onClose={onClose}
      data-panel-modal="replace-main-bot"
      footer={<>
        {failed && <Problem at="words" className="me-auto drawer:order-last">{t("mainBot.failed")}</Problem>}
        <Button className="drawer:hidden" onClick={onClose}>{t("common.cancel")}</Button>
        <Button look="primary" disabled={!choice} busy={saving} onClick={() => void confirm()}>{t("mainBot.confirm")}</Button>
      </>}
    >
      <SearchField value={query} onChange={setQuery} label={t("sidebar.grok.search")} autoFocus className="mb-2" />
      <div className="flex flex-col rounded-window bg-ink/[0.0275] p-1 overflow-y-auto overscroll-contain [--around:8px] [--row:40px] [scrollbar-width:thin] drawer:rounded-[16px] drawer:bg-menu drawer:p-0 drawer:[--around:0px] drawer:[--row:52px]" style={{ height: `calc(${Math.min(Math.max(others.length, 1), ROWS_IN_VIEW)} * var(--row) + var(--around))` }}>
        <RadioGroup label={t("mainBot.choose")} value={choice?.id ?? null} onValueChange={setPicked}>
          {found.map((bot) => (
            <RadioRow key={bot.id} value={bot.id} className="flex h-(--row) w-full shrink-0 items-center gap-3 rounded-field px-3 drawer:rounded-none drawer:px-4 ready:hover:bg-ink/6 data-checked:bg-ink/[0.08]">
              <RowAvatar bot={bot} />
              <span dir="auto" className="min-w-0 flex-1 truncate text-label tracking-[-0.08px] text-ink drawer:text-base drawer:leading-[18px]">{bot.name}</span>
              <Icon name="check" size={14} className={cn("shrink-0 text-ink", bot.id !== picked && "invisible")} />
            </RadioRow>
          ))}
        </RadioGroup>
        {!found.length && (
          <p className="m-0 flex h-10 items-center px-3 text-label tracking-[-0.08px] text-ink-secondary drawer:h-13 drawer:px-4 drawer:text-lead drawer:leading-[18px]">{others.length ? t("sidebar.noMatch", { query: query.trim() }) : t("mainBot.noOthers")}</p>
        )}
      </div>
    </Dialog>
  );
}
