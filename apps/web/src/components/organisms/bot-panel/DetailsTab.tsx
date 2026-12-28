import { useContext, useState } from "react";

import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { SelectPill } from "@/components/atoms/SelectPill";
import type { SimplePageId } from "./page-registry";
import { BotRoutines } from "@/components/organisms/routines/BotRoutines";
import { CheckInRow } from "@/components/organisms/check-in/CheckInRow";
import { ReviewLearningsRow } from "@/components/organisms/review-learnings/ReviewLearningsRow";
import { BotDmsCard } from "./BotDms";
import { OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { ConversationsCard } from "./ConversationsCard";
import { Card, LabelAction, PanelSections, PillRow, rowCls, RowText } from "@/components/molecules/rows";
import { ModelSelectRow } from "@/components/organisms/model-picker/ModelSelectRow";
import { ModelRowSlot } from "./model-row-slot";
import { BackupPill } from "./OwnModelPills";
import { UsageMeterRow } from "@/components/organisms/usage/UsageMeter";
import { answeringModel, ownModel, useThreadBackup } from "@/lib/thread-backup";
import { cn } from "@/lib/cn";
import { phoneApp } from "@/lib/store-app";
import { anotherVoiceSpeaks, BotSpeed, BotVoicePicker, languageOptions, ReadVoicesAgain, useBotVoice, voiceHint } from "@/components/organisms/voice/choose/BotVoice";
import { useVoiceSample } from "@/components/organisms/voice/choose/voice-sample";
import { MESSENGER_LABELS, MESSENGER_PLATFORMS, type MessengerPlatform } from "../../../../../../packages/shared/messengers";
import { openBotSettings } from "@/lib/open-settings";
import { wakeSystemControls } from "@/lib/system-control";
import { appLogo } from "@/components/organisms/connect-apps/logos";
import { ServiceTile } from "@/components/atoms/icons/ServiceIcon";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { ChatAppsModal } from "@/components/organisms/connect-apps/ChatAppsModal";
import { PhoneSettingsPage } from "./PhoneSettingsPage";
import { buttonCls } from "@/components/molecules/rows";
import { useChatApps } from "@/state/server-data/chat-apps";
import { stateLine } from "./chat-app-state";

type Derived = ReturnType<typeof useBotSettingsDerived>;

/** Grok's Voice chat card: Voice, Speed and Language as ghost select pills. Voice is the bot's speaking voice; speed and
 * language are kept per bot on this device. */
/** The bot's model as it was on Bot settings: the Model row with the provider's mark, then its plan's usage when the
 * engine reports one. No heading over it: its first row already says Model. */
export function ModelCard({ bot }: { bot: Bot }) {
  useThreadBackup(bot, bot.threadId);
  const engine = answeringModel(bot, bot.threadId, bot.modelSelection).instanceId;
  const HostRow = useContext(ModelRowSlot);
  return (
    <Card anchor="model">
      {HostRow ? <HostRow bot={bot} /> : (
        <div className="[&_[data-tour=model]>span:first-child]:flex! [&_[data-provider-mark]]:opacity-100!">
          <ModelSelectRow bot={bot} threadId={bot.threadId} title={t("botPanel.page.model")} />
        </div>
      )}
      {!HostRow && <ConversationBackupRow bot={bot} />}
      <UsageMeterRow engine={engine} />
    </Card>
  );
}

/** The conversation's backup beside its model: its bot's, No backup, or one of its own. */
function ConversationBackupRow({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  if (!task) return null;
  const own = ownModel(bot, bot.threadId);
  return (
    <div data-panel-row="backup" className={cn(rowCls, "max-sm:flex-wrap max-sm:[&>div:first-child]:basis-auto")}>
      <RowText title={t("model.backup.thisChat")} />
      <BackupPill
        bot={bot}
        main={own.follows === false ? own.selection : undefined}
        value={task.fallback}
        onChange={(fallback) => dispatch({ type: "updateTask", botId: bot.id, threadId: bot.threadId, patch: { fallback: fallback ?? null } })}
        className="-my-[3px] -me-[5px] max-sm:ms-auto"
      />
    </div>
  );
}

const BUTTONS_BESIDE_THE_NAME_AT_PHONE_WIDTH = cn(
  "max-md:flex-wrap max-md:content-start max-md:gap-y-0",
  "max-md:[&>:first-child]:contents max-md:[&>:is(span,button)]:-my-[3px]",
  "max-md:**:data-row-title:flex-1 max-md:**:data-row-hint:order-1 max-md:**:data-row-hint:basis-full",
);

export function VoiceChatCard({ bot, patch }: { bot: Bot; patch: Derived["patch"] }) {
  const voice = useBotVoice(bot);
  const own = voice?.own;
  const { phaseOf } = useVoiceSample();
  const didNotPlay = own && typeof own === "object" && own.inUse && phaseOf(own.inUse) === "failed";
  const hint = voice && (didNotPlay ? t("voice.sampleFailed") : voiceHint(voice));
  const rowHidesTheHint = phoneApp();
  const mustBeSaid = own && (typeof own === "string" || anotherVoiceSpeaks(own));
  return (
    <Card label={t("botPanel.section.voiceChat")} anchor="call" footnote={rowHidesTheHint && <span className="block min-h-[2lh]">{hint && (mustBeSaid || didNotPlay) ? hint : t("voice.bot.ownVoice", { name: bot.name })}</span>}>
      {voice && own && (
        <div data-panel-row="voice" className={cn(rowCls, "gap-1.5", !rowHidesTheHint && cn("max-md:min-h-[86px]!", BUTTONS_BESIDE_THE_NAME_AT_PHONE_WIDTH))}>
          <RowText title={t("voice.bot.voice")} hint={hint} />
          {own === "failed" && <ReadVoicesAgain onPress={voice.readAgain} />}
          {typeof own === "object" && <BotVoicePicker own={own} onPick={(next) => patch({ voices: { ...bot.voices, ...own.patchFor(next).voices } })} />}
        </div>
      )}
      {voice && (
        <div data-panel-row="speed" className={cn(rowCls, "gap-1.5")}>
          <RowText title={t("botPanel.voice.speed")} />
          <BotSpeed bot={bot} voice={voice} onChange={(speed) => patch({ voiceSpeed: String(speed) })} className="w-[322px] max-w-[56%] shrink-0" />
        </div>
      )}
      <PillRow row="language" label={t("botPanel.voice.language")} hint={t("voice.bot.languageHint")} className={cn(!rowHidesTheHint && BUTTONS_BESIDE_THE_NAME_AT_PHONE_WIDTH)}>
        <SelectPill
          data-panel-select="language"
          aria-label={t("botPanel.voice.language")}
          value={bot.voiceLanguage ?? "auto"}
          className="mr-0 h-7 gap-1.5 rounded-full border-0 bg-ink/8 pl-3 pr-2.5 hover:bg-ink/12 aria-expanded:bg-ink/16"
          options={languageOptions()}
          onChange={(language: string) => patch({ voiceLanguage: language })}
        />
      </PillRow>
    </Card>
  );
}

export function ChannelsCard({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const { value, failed, askAgain } = useChatApps(bot.id);
  const [onPhone, setOnPhone] = useState<{ app: MessengerPlatform; open: boolean } | null>(null);
  const open = (app: MessengerPlatform) => {
    if (!phoneApp()) return dispatch(openBotSettings({ id: bot.id, row: "chatApps", chatApp: app }));
    wakeSystemControls();
    setOnPhone({ app, open: true });
  };
  const closeOnPhone = () => setOnPhone((shown) => shown && { ...shown, open: false });
  const actions = [t("placeSetup.connect"), t("connectApps.manageApp"), t("common.tryAgain")];
  return (
    <Card label={t("botPanel.section.channels")} anchor="channels" action={value && failed && <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction>}>
      {MESSENGER_PLATFORMS.map((platform) => {
        const name = MESSENGER_LABELS[platform];
        const logo = appLogo(platform);
        const app = value?.platforms.find((one) => one.platform === platform);
        const unread = !app && failed;
        const action = unread ? t("common.tryAgain") : t(!app || app.state === "not_connected" ? "placeSetup.connect" : "connectApps.manageApp");
        return (
          <div key={platform} data-panel-row={platform} className={cn(rowCls, "gap-2.5")}>
            <ServiceTile size={28} card={{ label: name, image: logo?.src, padded: logo?.padded }} />
            <RowText title={name} hint={<span className={cn((unread || app?.state === "error") && "text-danger")}>{(app && stateLine(app)) || (unread && t("chatApps.loadFailed")) || "\u00a0"}</span>} />
            <button type="button" data-panel-action={platform} aria-label={`${action}: ${name}`} disabled={!app && !unread} className={cn(buttonCls, "min-w-20 px-3 disabled:invisible")}
              onClick={() => (unread ? void askAgain() : open(platform))}>
              <SteadyLabel words={actions}>{action}</SteadyLabel>
            </button>
          </div>
        );
      })}
      {onPhone && (
        <PhoneSettingsPage open={onPhone.open} pageId={`chatApps:${onPhone.app}`} onClose={closeOnPhone}>
          <ChatAppsModal bot={bot} only={onPhone.app} />
        </PhoneSettingsPage>
      )}
    </Card>
  );
}

/** Grok's Details tab (routines or the line saying what one is, then Voice chat), with the few native rows Grok has no
 * home for: the bot's conversations, Work until done, its model and how much it asks first. */
export function DetailsTab({ bot }: {
  bot: Bot;
  derived: Derived;
  onOpen: (page: SimplePageId) => void;
}) {
  return (
    <PanelSections data-panel-tabpanel="details">
      <ReviewLearningsRow bot={bot} />
      <CheckInRow bot={bot} />
      <BotRoutines bot={bot} />
      <ConversationsCard bot={bot} />
      <BotDmsCard bot={bot} />
      <OffWhileOffline><ChannelsCard bot={bot} /></OffWhileOffline>
      <OffWhileOffline><ModelCard bot={bot} /></OffWhileOffline>
    </PanelSections>
  );
}
