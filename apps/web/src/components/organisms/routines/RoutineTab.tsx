import { useEffect, useState } from "react";

import { botAccentScope } from "@/lib/bot-accent";
import { automationSentence } from "@/lib/automations";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { MoreHorizontal } from "@/icons";
import { useAutomationActions } from "./actions";
import { SidePageHead } from "@/components/molecules/PageHead";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { OfflineLine, OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { mayRunNow, RoutineBody, routineMenu, whenNext } from "./RoutineBody";
import { useRoutineDraft } from "./routine-drafts";
import { useShownRoutine, type ShownRoutine } from "./routine-saves";
import { Menu, MenuTrigger } from "@/components/molecules/Menu";
import { Gone } from "@/components/molecules/EmptyNote";
import { tabId, type TabOf } from "@/components/organisms/right-side/tab-kinds";
import { BotSwitch } from "@/components/molecules/BotSwitch";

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
      <SidePageHead wide title={title} rename={{ label: t("routines.inline.name"), value: draft.name, maxLength: 80, onChange: (name) => draft.change({ name }) }}
        about={deleting ? t("routines.delete.ask") : whenNext(automation, bot)} error={deleting ? null : error}>
        <div className="flex items-center gap-2 @max-[420px]:w-full">
        {deleting ? (
          <>
            <Button size="row" autoFocus onClick={() => setDeleting(false)}>{t("common.cancel")}</Button>
            <Button size="row" look="danger" data-routine-action="confirm-delete" busy={Boolean(actions.busy)} onClick={() => void remove()}>{t("common.delete")}</Button>
          </>
        ) : (
          <>
            <div className="@max-[420px]:order-2">
              <Menu label={t("mobile.routines.actions")} rows={routineMenu(shown, bot, actions, (routineId) => dispatch({ type: "openRoutine", routineId, botId: bot.id }), () => setDeleting(true))}>
                <MenuTrigger render={<IconButton size="row" label={t("mobile.routines.actions")}><MoreHorizontal size={16} /></IconButton>} />
              </Menu>
            </div>
            {!bot.hidden && (
              <Button size="row" busy={actions.busy?.startsWith("run:")} busyLabel={t("automations.starting")} data-routine-action="run" disabled={!mayRunNow(automation, actions)} onClick={() => void actions.runNow(automation)} className="@max-[420px]:order-1">
                {t("automations.runNow")}
              </Button>
            )}
            <BotSwitch
              color={bot.color}
              checked={automation.enabled}
              disabled={bot.hidden}
              aria-label={t("automations.toggle", { name: title })}
              onClick={() => actions.toggle(automation)}
              className="ms-2 @max-[420px]:order-3 @max-[420px]:ms-auto"
            />
          </>
        )}
        </div>
      </SidePageHead>
      <RoutineBody bot={bot} shown={shown} draft={draft} actions={actions} onMoved={(botId) => { close(); dispatch({ type: "openRoutine", routineId: automation.id, botId }); }} />
    </div>
  );
}
