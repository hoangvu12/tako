import { useEffect, useState } from "react";

import { botAccentScope } from "@/lib/bot-accent";
import { automationSentence } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { MoreHorizontal } from "@/icons";
import { useAutomationActions } from "./actions";
import { BotSwitch } from "@/components/molecules/rows";
import { OfflineLine, OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { mayRunNow, RoutineBody, routineMenu, whenNext } from "./RoutineBody";
import { pillCls } from "@/components/molecules/RoutineRows";
import { useRoutineDraft } from "./routine-drafts";
import { useShownRoutine, type ShownRoutine } from "./routine-saves";
import { SidebarPopoverMenu } from "@/components/molecules/SidebarPopoverMenu";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { Gone } from "@/components/molecules/Gone";
import { tabId, type TabOf } from "@/components/organisms/right-side/tab-kinds";

export function RoutineTab({ tab }: { tab: TabOf<"routine"> }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === tab.botId);
  const shown = useShownRoutine(tab.routineId);
  if (!bot || !shown) return state.hydrated && state.routinesLoadState !== "loading" && <Gone>{t("side.routine.gone")}</Gone>;
  return (
    <OnBotDevice of={bot}>
      <div {...botAccentScope(bot.color)} className="min-w-0 flex-1 overflow-y-auto pb-6 pe-6 ps-3.5 pt-5 max-md:pe-3.5">
        <OfflineLine name={bot.name} />
        <OffWhileOffline><RoutinePage tab={tab} bot={bot} shown={shown} /></OffWhileOffline>
      </div>
    </OnBotDevice>
  );
}

function RoutinePage({ tab, bot, shown }: { tab: TabOf<"routine">; bot: Bot; shown: ShownRoutine }) {
  const { dispatch } = useStore();
  const { automation } = shown;
  const id = tabId(tab);
  const actions = useAutomationActions();
  const draft = useRoutineDraft(id, { name: automation.name, prompt: automation.instructions });
  const [deleting, setDeleting] = useState(false);
  const title = automation.name.trim() || automationSentence(automation, bot.name);
  useEffect(() => {
    if (title !== tab.name) dispatch({ type: "renameTab", id, name: title });
  }, [title, tab.name, id, dispatch]);

  const close = () => dispatch({ type: "closeTab", id, keepsSide: true });
  const remove = async () => { if (await actions.remove(automation)) close(); else setDeleting(false); };
  const error = actions.addressError ? undefined : actions.error;
  return (
    <div data-routine-page={automation.id} className="@container">
      <header className="flex items-center gap-2 px-3.5 @max-[420px]:flex-wrap">
        <div className="min-w-0 flex-1 @max-[420px]:basis-full">
          <h2 className="m-0">
            <input
              aria-label={t("routines.inline.name")}
              value={draft.name}
              placeholder={title}
              maxLength={80}
              onChange={(event) => draft.change({ name: event.target.value })}
              className="-mx-1.5 block w-[calc(100%+12px)] truncate rounded-md border-0 bg-transparent px-1.5 py-0 text-[17px] font-semibold leading-6 text-ink outline-none hover:bg-ink/[0.04] focus:bg-ink/[0.06]"
            />
          </h2>
          <p role={error ? "alert" : undefined} className={cn("m-0 truncate text-[13px] leading-[18px]", error ? "text-danger" : "text-ink-secondary")} title={error || undefined}>
            {deleting ? t("routines.delete.ask") : error || whenNext(automation)}
          </p>
        </div>
        {deleting ? (
          <>
            <button type="button" autoFocus onClick={() => setDeleting(false)} className={pillCls}>{t("common.cancel")}</button>
            <button type="button" data-routine-action="confirm-delete" disabled={Boolean(actions.busy)} onClick={() => void remove()} className={cn(pillCls, "bg-danger text-danger-ink enabled:hover:bg-danger enabled:hover:brightness-110")}>{t("common.delete")}</button>
          </>
        ) : (
          <>
            <div className="@max-[420px]:order-2">
              <SidebarPopoverMenu
                grok
                placement="below"
                align="end"
                ariaLabel={t("mobile.routines.actions")}
                triggerClassName="flex size-7 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:bg-ink/[0.08] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                renderTrigger={() => <MoreHorizontal size={16} aria-hidden="true" />}
                items={routineMenu(shown, actions, (routineId) => dispatch({ type: "openRoutine", routineId, botId: bot.id }), () => setDeleting(true))}
              />
            </div>
            <button type="button" data-routine-action="run" disabled={!mayRunNow(automation, actions)} onClick={() => void actions.runNow(automation)} className={cn(pillCls, "@max-[420px]:order-1")}>
              <SteadyLabel words={[t("automations.runNow"), t("automations.starting")]}>{t(actions.busy?.startsWith("run:") ? "automations.starting" : "automations.runNow")}</SteadyLabel>
            </button>
            <BotSwitch
              color={bot.color}
              checked={automation.enabled}
              disabled={actions.busy?.startsWith("toggle:")}
              aria-label={t("automations.toggle", { name: title })}
              onClick={() => void actions.toggle(automation)}
              className="ms-2 @max-[420px]:order-3 @max-[420px]:ms-auto"
            />
          </>
        )}
      </header>
      <RoutineBody bot={bot} shown={shown} draft={draft} actions={actions} onMoved={(botId) => { close(); dispatch({ type: "openRoutine", routineId: automation.id, botId }); }} />
    </div>
  );
}
