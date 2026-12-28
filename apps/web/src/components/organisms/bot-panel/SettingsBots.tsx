import { useOwnerRecord } from "@/lib/owner-record";
import { OwnerRecordNotice } from "@/components/organisms/computers/FromOwner";
import { OfflineLine, OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { t } from "@/lib/i18n";
import type { SettingsBotTarget } from "@/lib/open-settings";
import { useNewBotModel } from "@/state/server-data/bot-defaults";
import { BotEditorStore, useStore, type Bot } from "@/state/store";
import { useBotSettingsDerived } from "./useBotSettingsDerived";
import { PanelModal } from "@/components/organisms/bot-panel/modals/PanelModals";
import { sheetLabel, type SheetPage } from "@/components/organisms/bot-panel/modals/panel-modal";
import { RowText, rowCls } from "@/components/molecules/Row";
import { SheetInSettings } from "@/components/molecules/SheetPane";
import { useSubPage, type SubPage } from "@/components/molecules/sub-page";
import { MESSENGER_LABELS } from "../../../../../../packages/shared/messengers";
import { ModelPicker } from "@/components/organisms/model-picker/ModelPicker";
import { Card } from "@/components/molecules/RowGroup";
import { LoadFailed } from "@/components/molecules/LoadFailed";
import { Problem } from "@/components/molecules/Problem";

export function targetPages(target: SettingsBotTarget, bot: Bot): SubPage[] {
  const page = { id: `bot:${target.row}`, title: sheetLabel(target.row, bot) };
  if ("job" in target) return [page, { id: target.job.id, title: target.job.name }];
  return "chatApp" in target ? [page, { id: target.chatApp, title: MESSENGER_LABELS[target.chatApp] }] : [page];
}

export function BotsPane({ bot, onDone }: { bot: Bot; onDone: () => void }) {
  const { stack } = useSubPage();
  const top = stack?.[0]?.id;
  const record = useOwnerRecord(bot);
  if (record !== "here") return <OwnerRecordNotice record={record} of={bot} />;
  if (!top) return null;
  return <OnBotDevice of={bot}><OfflineLine name={bot.name} /><OffWhileOffline><BotPage key={top} bot={bot} page={top.slice("bot:".length) as SheetPage} onDone={onDone} /></OffWhileOffline></OnBotDevice>;
}

export function BotDefaultsRows() {
  return (
    <Card label={t("settings.advanced.bots.defaults")} data-settings-block="bot-defaults">
      <NewBotModelRow />
    </Card>
  );
}

const DEFAULTS_ID = "new-bot-defaults";

function NewBotModelRow() {
  const parent = useStore();
  const { selection, failed, askAgain, notSaved, pick } = useNewBotModel();
  if (!selection) return failed ? <LoadFailed askAgain={askAgain}>{t("settings.newBotModel.loadFailed")}</LoadFailed> : (
    <div className={rowCls} aria-busy="true">
      <RowText title={t("settings.newBotModel.title")} />
      <span className="h-7" />
    </div>
  );
  const bot: Bot = {
    id: DEFAULTS_ID, threadId: DEFAULTS_ID, name: "", title: "", description: "", soul: "",
    color: "green", notifications: true, unread: false, messages: [], modelSelection: selection,
  };
  const scoped: ReturnType<typeof useStore> = {
    ...parent,
    state: { ...parent.state, bots: [bot, ...parent.state.bots] },
    flushBotPatches: async () => bot,
    dispatch: (action) => {
      if (action.type === "setModel" && action.botId === DEFAULTS_ID) pick(action.selection);
      else parent.dispatch(action);
    },
  };
  return (
    <>
      <BotEditorStore value={scoped}>
        <div className={rowCls}>
          <ModelPicker bot={bot} threadId={bot.threadId} forThisOnly label={<RowText title={t("settings.newBotModel.title")} />} />
        </div>
      </BotEditorStore>
      <Problem at="row">{notSaved}</Problem>
    </>
  );
}

function BotPage({ bot, page, onDone }: { bot: Bot; page: SheetPage; onDone: () => void }) {
  const derived = useBotSettingsDerived(bot);
  return (
    <SheetInSettings.Provider value={1}>
      <div data-bot-page={page} className="contents">
        <PanelModal page={page} bot={bot} derived={derived} onClose={onDone} />
      </div>
    </SheetInSettings.Provider>
  );
}
