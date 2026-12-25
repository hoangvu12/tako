import { useEffect, useState } from "react";

import { useOwnerRecord } from "@/lib/owner-record";
import { OwnerRecordNotice } from "./FromOwner";
import { OfflineLine, OffWhileOffline } from "./OfflineDevice";
import { OnBotDevice } from "./OnBotDevice";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { startingTemplate, type BotDefaultsAnswer } from "@/lib/new-bot";
import type { SettingsBotTarget } from "@/lib/open-settings";
import { BotEditorStore, useStore, type Bot, type ModelSelection } from "@/state/store";
import { useDeviceApi } from "@/lib/other-device";
import { useBotSettingsDerived } from "./bot-settings/useBotSettingsDerived";
import { PanelModal } from "./bot-panel/modals/PanelModals";
import { sheetLabel, type SheetPage } from "./bot-panel/modals/panel-modal";
import { rowCls, RowText, SheetInSettings, useSubPage } from "./ListRows";
import { ModelPicker } from "./ModelPicker";
import { SettingsGroup, SettingsRows } from "./SettingsPrimitives";
import { DialogPane } from "./ui/GrokDialog";
import { NewBotEffortRow } from "./AppSettingsRows";
import { LoadFailedRow } from "./usage/LoadFailedRow";

/** The page a target's row opens, as Settings' page stack holds it. */
export function targetPage(target: SettingsBotTarget, bot: Bot): { id: string; title: string } {
  return { id: `bot:${target.row}`, title: sheetLabel(target.row, bot) };
}

export function BotsPane({ bot, onDone }: { bot: Bot; onDone: () => void }) {
  const { stack } = useSubPage();
  const top = stack?.[0]?.id;
  const record = useOwnerRecord(bot);
  if (record !== "here") return <OwnerRecordNotice record={record} of={bot} />;
  if (!top) return null;
  return <OnBotDevice of={bot}><OfflineLine name={bot.name} /><OffWhileOffline><BotPage key={top} bot={bot} page={top.slice("bot:".length) as SheetPage} onDone={onDone} /></OffWhileOffline></OnBotDevice>;
}

/** Defaults for new bots: on the Models pane, the only part of Bots that is not one bot's own. Just the model and how
 * hard it thinks; a bot's name, look and the rest are chosen while making it, and the saved template keeps its values. */
export function BotDefaultsRows() {
  return (
    <SettingsGroup label={t("settings.advanced.bots.defaults")} block="bot-defaults">
      <SettingsRows>
        <NewBotModelRow />
        <NewBotEffortRow />
      </SettingsRows>
    </SettingsGroup>
  );
}

const MODEL_AS_SELECT = cn(
  "[&_[data-tour=model]]:h-7! [&_[data-tour=model]]:max-w-[240px]! [&_[data-tour=model]]:gap-1.5! [&_[data-tour=model]]:ps-3! [&_[data-tour=model]]:pe-2! [&_[data-tour=model]]:tracking-[-0.08px]",
  "[&_[data-tour=model]]:bg-ink/[0.06] [&_[data-tour=model]]:text-ink! [&_[data-tour=model]]:inset-ring-0! [&_[data-tour=model]:hover]:bg-ink/[0.09] [&_[data-tour=model][aria-expanded=true]]:bg-ink/[0.09]",
  "[&_[data-tour=model]>span:first-child]:hidden [&_[data-tour=model]_[data-usage-bars]]:hidden",
  "[&_[data-tour=model]>svg:last-child]:ms-0! [&_[data-tour=model]>svg:last-child]:size-2.5! [&_[data-tour=model]>svg:last-child]:text-ink/[0.66]!",
);

const DEFAULTS_ID = "new-bot-defaults";

/** The model every new bot starts on: the bot model picker over a stand-in bot, its choice saved as the workspace default. */
function NewBotModelRow() {
  const api = useDeviceApi();
  const parent = useStore();
  const [selection, setSelection] = useState<ModelSelection | null>(null);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    void api<BotDefaultsAnswer>("/api/bot-defaults").then((answer) => {
      const saved = startingTemplate(answer, false).profile.modelSelection;
      if (live && saved) setSelection(saved);
    }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [api, attempt]);
  if (!selection) return failed ? <LoadFailedRow text={t("settings.newBotModel.loadFailed")} onRetry={() => setAttempt((n) => n + 1)} /> : null;
  const save = (next: ModelSelection) => {
    const previous = selection;
    setSelection(next);
    setError("");
    api("/api/config", { method: "PATCH", body: JSON.stringify({ defaultModelSelection: next }) })
      .catch(() => { setSelection(previous); setError(t("settings.newBotModel.error")); });
  };
  const bot: Bot = {
    id: DEFAULTS_ID, threadId: DEFAULTS_ID, name: "", title: "", description: "", soul: "",
    color: "green", notifications: true, unread: false, messages: [], modelSelection: selection,
  };
  const scoped: ReturnType<typeof useStore> = {
    ...parent,
    state: { ...parent.state, bots: [bot, ...parent.state.bots] },
    flushBotPatches: async () => bot,
    dispatch: (action) => {
      if (action.type === "setModel" && action.botId === DEFAULTS_ID) save(action.selection);
      else parent.dispatch(action);
    },
  };
  return (
    <>
      <BotEditorStore value={scoped}>
        <div className={cn(rowCls, MODEL_AS_SELECT)}>
          <ModelPicker bot={bot} threadId={bot.threadId} contained size="sm" label={<RowText title={t("settings.newBotModel.title")} />} />
        </div>
      </BotEditorStore>
      {error && <p role="alert" className="px-2 pb-1.5 text-[13px] leading-[18px] text-danger">{error}</p>}
    </>
  );
}

function BotPage({ bot, page, onDone }: { bot: Bot; page: SheetPage; onDone: () => void }) {
  const derived = useBotSettingsDerived(bot);
  return (
    <SheetInSettings.Provider value={1}>
      <DialogPane.Provider value>
        <div data-bot-page={page} className="contents">
          <PanelModal page={page} bot={bot} derived={derived} onClose={onDone} />
        </div>
      </DialogPane.Provider>
    </SheetInSettings.Provider>
  );
}
