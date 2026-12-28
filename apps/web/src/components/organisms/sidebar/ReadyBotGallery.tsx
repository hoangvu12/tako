import { useState } from "react";
import { BotCreationDraft } from "@/lib/bot-creation-draft";
import { createConfiguredBot } from "@/lib/create-configured-bot";
import { announceNewBot } from "@/lib/new-bot";
import { startingTemplate, useNewestBotDefaults } from "@/state/server-data/bot-defaults";
import { TakoAvatar } from "@/components/atoms/Avatar";
import { Button } from "@/components/atoms/Button";
import { READY_BOT_CATEGORIES, READY_BOTS, matchesReadyBot, readyBot, readyBotTemplate, type ReadyBotCategory } from "@/lib/ready-bots";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useStore, type Bot } from "@/state/store";
import { friendlyError } from "@/lib/plain-error";

const CATEGORY_KEYS: Record<ReadyBotCategory, LocaleKey> = {
  everyday: "readyBots.category.everyday", work: "readyBots.category.work", writing: "readyBots.category.writing",
  design: "readyBots.category.design", sales: "readyBots.category.sales", personal: "readyBots.category.personal",
};

export function ReadyBotGallery({ search, onAdded }: {
  search: string;
  onAdded: (bot: Bot) => void;
}) {
  const [category, setCategory] = useState<ReadyBotCategory | null>(null);
  const { state, dispatch } = useStore();
  const [making, setMaking] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ id: string; reason: string } | null>(null);
  const newestDefaults = useNewestBotDefaults();
  const fail = (id: string, reason: string) => { setFailure({ id, reason }); dispatch({ type: "error", message: reason }); };
  const add = async (id: string) => {
    const ready = readyBot(id);
    if (!ready || making || state.botCreationPending) return;
    setFailure(null);
    setMaking(id);
    dispatch({ type: "botCreationPending", on: true });
    try {
      const defaults = startingTemplate(await newestDefaults(), true);
      const draft = new BotCreationDraft(readyBotTemplate(defaults, ready), () => {});
      const { bot, warnings } = await createConfiguredBot(draft);
      announceNewBot(dispatch, bot, warnings, { template: ready.id });
      onAdded(bot);
    } catch (cause) {
      fail(id, friendlyError(cause));
    } finally {
      dispatch({ type: "botCreationPending", on: false });
      setMaking(null);
    }
  };
  const visible = READY_BOTS.filter((bot) => (!category || bot.category === category) && matchesReadyBot(bot, search));
  if (search.trim() && visible.length === 0) return null;
  return <section className="mb-8" aria-labelledby="ready-bots-title">
    <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1.5 pl-2.5 pr-1">
      <h3 id="ready-bots-title" className="m-0 text-[12px] font-normal leading-4 text-ink/56">{t("readyBots.title")}</h3>
    </div>
    <div className="mb-2 mt-1 flex flex-wrap gap-2" role="group" aria-label={t("readyBots.categories")}>
      {[null, ...READY_BOT_CATEGORIES].map((value) => <Button key={value ?? "all"} size="row" look={category === value ? "primary" : "secondary"} aria-pressed={category === value} onClick={() => setCategory(value)}>
        {value ? t(CATEGORY_KEYS[value]) : t("readyBots.all")}
      </Button>)}
    </div>
    <div className="-mx-3 grid grid-cols-1 md:grid-cols-2">
      {visible.map((bot) => <article key={bot.id} data-ready-bot={bot.id} title={bot.description} className="flex min-w-0 items-center gap-3 rounded-[16px] p-3 hover:bg-ink/[0.035]">
        <TakoAvatar color={bot.look.color} size={32} animated={false} label={bot.name} />
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          <h4 className="m-0 truncate text-[13px] font-medium leading-[18px] text-ink">{bot.name}</h4>
          {failure?.id === bot.id
            ? <p role="alert" className="m-0 break-words text-[13px] leading-[18px] text-danger">{failure.reason}</p>
            : <p className="m-0 truncate text-[13px] leading-[18px] text-ink/68">{bot.title} · {t(CATEGORY_KEYS[bot.category])}</p>}
        </div>
        <Button size="row" busy={making === bot.id} disabled={making !== null} aria-label={t("readyBots.addAria", { name: bot.name, title: bot.title })} onClick={() => void add(bot.id)}>{t("readyBots.add")}</Button>
      </article>)}
    </div>
  </section>;
}
