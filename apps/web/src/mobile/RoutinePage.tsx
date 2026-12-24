import { useRef } from "react";

import { useAutomationActions } from "@/components/automations/actions";
import { BotSwitch } from "@/components/bot-panel/rows";
import { askConfirm } from "@/components/ConfirmDialog";
import { OfflineLine, OffWhen } from "@/components/OfflineDevice";
import { OnBotDevice } from "@/components/OnBotDevice";
import { mayRunNow, RoutineBody, routineMenu, whenNext } from "@/components/routines/RoutineBody";
import { useRoutineDraft } from "@/components/routines/routine-drafts";
import { Surface } from "@/components/routines/RoutineRows";
import { useShownRoutine, type ShownRoutine } from "@/components/routines/routine-saves";
import { tabId } from "@/components/right-side/tab-kinds";
import { rowCls } from "@/components/ListRows";
import { SidebarPopoverMenu, type SidebarMenuItem } from "@/components/SidebarPopoverMenu";
import { SteadyLabel } from "@/components/ui/SteadyLabel";
import { automationSentence } from "@/lib/automations";
import { botAccentScope } from "@/lib/bot-accent";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { systemMenu } from "@/lib/system-menu";
import { useStore, type Bot } from "@/state/store";
import { botOpensTo } from "@/state/thread-navigation";
import { MessageSquare, MoreHorizontal } from "../icons";
import { SheetPush } from "./SheetPush";

interface PageProps {
  id: string | null;
  onClose: () => void;
  onOpenCopy: (id: string) => void;
  closeSheetForChat?: (bot: Bot) => void;
}

export function RoutinePage(props: PageProps) {
  const { state } = useStore();
  const shown = useShownRoutine(props.id);
  const last = useRef<ShownRoutine | null>(null);
  if (shown) last.current = shown;
  const drawn = shown ?? last.current;
  const bot = state.bots.find((one) => one.id === drawn?.automation.botId);
  if (!drawn || !bot) return null;
  return <OnBotDevice of={bot}><Page {...props} key={drawn.automation.id} open={shown !== null} shown={drawn} bot={bot} /></OnBotDevice>;
}

function Page({ open, shown, bot, onClose, onOpenCopy, closeSheetForChat }: PageProps & { open: boolean; shown: ShownRoutine; bot: Bot }) {
  const { dispatch } = useStore();
  const { automation } = shown;
  const actions = useAutomationActions();
  const draft = useRoutineDraft(tabId({ kind: "routine", botId: bot.id, routineId: automation.id, name: "" }), { name: automation.name, prompt: automation.instructions });
  const offline = useOtherDevice()?.offline;
  const title = automation.name.trim() || automationSentence(automation, bot.name);
  const askDelete = async () => {
    const sure = await askConfirm({ title: t("routines.inline.deleteConfirm", { name: title }), body: t("routines.delete.ask"), confirmLabel: t("common.delete"), tone: "danger" });
    if (sure && await actions.remove(automation)) onClose();
  };
  const openChat = () => {
    closeSheetForChat?.(bot);
    dispatch({ type: "switchTask", botId: bot.id, threadId: botOpensTo(bot) });
  };
  const items: SidebarMenuItem[] = [
    ...(closeSheetForChat ? [{ key: "chat", label: t("mobile.routines.results"), icon: <MessageSquare size={16} aria-hidden="true" />, onSelect: openChat }] : []),
    ...routineMenu(shown, actions, onOpenCopy, () => void askDelete()),
  ];
  const openSystemMenu = async () => {
    const corner = new DOMRect(window.innerWidth - 60, 0, 44, 60);
    const key = await systemMenu()?.(corner, items.map((item) => ({ key: item.key, label: item.label, disabled: item.disabled, danger: item.key === "delete", separated: item.separatorBefore })));
    items.find((item) => item.key === key)?.onSelect();
  };
  const error = actions.addressError ? undefined : actions.error;
  return (
    <SheetPush
      open={open}
      onClose={onClose}
      title={title}
      pageId="routine"
      flush
      childrenHandleOffline
      actions={[{ key: "menu", symbol: "ellipsis", label: t("mobile.routines.actions"), disabled: offline, onPress: () => void openSystemMenu() }]}
      webBarActions={!offline && (
        <SidebarPopoverMenu
          items={items}
          ariaLabel={t("mobile.routines.actions")}
          placement="below"
          align="end"
          triggerClassName="rounded-full"
          renderTrigger={() => <span className="mobile-press flex size-11 items-center justify-center rounded-full bg-menu text-ink"><MoreHorizontal size={20} /></span>}
        />
      )}
    >
      <OffWhen off={offline} className="flex min-h-0 flex-1 flex-col">
        <div {...botAccentScope(bot.color)} data-routine-page={automation.id} className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
          <OfflineLine name={bot.name} />
          <Surface className="mt-1">
            <div className={rowCls}>
              <span role={error ? "alert" : undefined} className={cn("min-w-0 flex-1 text-[16px] leading-[22px]", error ? "text-danger" : "text-ink")}>{error || whenNext(automation)}</span>
              <BotSwitch color={bot.color} checked={automation.enabled} disabled={actions.busy?.startsWith("toggle:")} aria-label={t("automations.toggle", { name: title })} onClick={() => void actions.toggle(automation)} />
            </div>
          </Surface>
          <RoutineBody bot={bot} shown={shown} draft={draft} actions={actions} onMoved={onClose} onOpenRun={closeSheetForChat && (() => closeSheetForChat(bot))} />
        </div>
        <div className="shrink-0 px-4 pb-3 pt-3">
          <button type="button" data-routine-action="run" disabled={!mayRunNow(automation, actions)} onClick={() => void actions.runNow(automation)} className="mobile-press flex h-12 w-full items-center justify-center rounded-full bg-ink text-[16px] font-semibold text-app disabled:opacity-40">
            <SteadyLabel words={[t("automations.runNow"), t("automations.starting")]}>{t(actions.busy?.startsWith("run:") ? "automations.starting" : "automations.runNow")}</SteadyLabel>
          </button>
        </div>
      </OffWhen>
    </SheetPush>
  );
}
