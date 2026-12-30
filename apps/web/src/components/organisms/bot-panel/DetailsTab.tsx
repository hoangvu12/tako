import { useContext, useState } from "react";

import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { Button } from "@/components/atoms/Button";
import { Dropdown } from "@/components/molecules/Dropdown";
import { BotRoutines } from "@/components/organisms/routines/BotRoutines";
import { CheckInRow } from "@/components/organisms/check-in/CheckInRow";
import { ReviewLearningsRow } from "@/components/organisms/review-learnings/ReviewLearningsRow";
import { BotDmsCard } from "./BotDms";
import { OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { ConversationsCard } from "./ConversationsCard";
import { Card, PanelSections } from "@/components/molecules/RowGroup";
import { HintOrError, ItemRow, RowText, rowCls } from "@/components/molecules/Row";
import { ModelPicker } from "@/components/organisms/model-picker/ModelPicker";
import { ModelRowSlot } from "./model-row-slot";
import { BackupPill } from "./OwnModelPills";
import { UsageMeterRow } from "@/components/organisms/usage/UsageMeter";
import { answeringModel, ownModel, useThreadBackup } from "@/lib/thread-backup";
import { cn } from "@/lib/cn";
import { phoneApp } from "@/lib/store-app";
import { WindowPresence } from "@/components/molecules/Window";
import { AddVoice } from "../voice/own/AddVoice";
import { anotherVoiceSpeaks, BotSpeed, BotVoicePicker, languageOptions, ReadVoicesAgain, useBotVoice, voiceHint } from "../voice/choose/BotVoice";
import { useVoiceSample } from "../voice/choose/voice-sample";
import { MESSENGER_LABELS, MESSENGER_PLATFORMS, type MessengerPlatform } from "../../../../../../packages/shared/messengers";
import { openBotSettings } from "@/lib/open-settings";
import { wakeSystemControls } from "@/lib/system-control";
import { appLogo } from "@/components/organisms/connect-apps/logos";
import { ServiceTile } from "@/components/atoms/icons/ServiceIcon";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { ChatAppsModal } from "@/components/organisms/connect-apps/ChatAppsModal";
import { PhoneSettingsPage } from "./PhoneSettingsPage";
import { useChatApps } from "@/state/server-data/chat-apps";
import { stateLine } from "./chat-app-state";
import { NotRefreshed } from "@/components/molecules/LoadFailed";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export function ModelCard({ bot }: { bot: Bot }) {
  useThreadBackup(bot, bot.threadId);
  const engine = answeringModel(bot, bot.threadId, bot.modelSelection).instanceId;
  const HostRow = useContext(ModelRowSlot);
  return (
    <Card anchor="model">
      {HostRow ? <HostRow bot={bot} /> : (
        <div data-panel-row="model" className={rowCls}>
          <ModelPicker bot={bot} threadId={bot.threadId} label={<RowText title={t("botPanel.page.model")} />} />
        </div>
      )}
      {!HostRow && <ConversationBackupRow bot={bot} />}
      <UsageMeterRow engine={engine} />
    </Card>
  );
}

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
        className="max-sm:ms-auto"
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
  const [isAddingAVoice, setAddingAVoice] = useState(false);
  const { phaseOf } = useVoiceSample();
  const didNotPlay = own && typeof own === "object" && own.inUse && phaseOf(own.inUse) === "failed";
  const hint = voice && (didNotPlay ? t("voice.sampleFailed") : voiceHint(voice));
  const rowHidesTheHint = phoneApp();
  const mustBeSaid = own && (typeof own === "string" || anotherVoiceSpeaks(own));
  return (
    <Card label={t("botPanel.section.voiceChat")} anchor="call" footnote={rowHidesTheHint && <span className="block min-h-[2lh]">{hint && (mustBeSaid || didNotPlay) ? hint : t("voice.bot.ownVoice", { name: bot.name })}</span>}>
      {voice && own && (
        <div data-panel-row="voice" className={cn(rowCls, "gap-1.5", typeof own === "object" && own.mine && "[--row-hint-space:normal] [--row-hint-overflow:visible]", !rowHidesTheHint && cn("max-md:min-h-[86px]!", BUTTONS_BESIDE_THE_NAME_AT_PHONE_WIDTH))}>
          <RowText title={t("voice.bot.voice")} hint={hint} />
          {own === "failed" && <ReadVoicesAgain onPress={voice.readAgain} />}
          {typeof own === "object" && <BotVoicePicker own={own} onPick={(next) => patch(own.picksWith(next))} onAdd={() => setAddingAVoice(true)} />}
        </div>
      )}
      {voice && (
        <div data-panel-row="speed" className={cn(rowCls, "gap-1.5")}>
          <RowText title={t("botPanel.voice.speed")} />
          <BotSpeed bot={bot} voice={voice} onChange={(speed) => patch({ voiceSpeed: String(speed) })} className="w-[322px] max-w-[56%] shrink-0" />
        </div>
      )}
      <ItemRow data-panel-row="language" data-select-row="" title={t("botPanel.voice.language")} hint={t("voice.bot.languageHint")}>
        <Dropdown
          data-panel-select="language"
          label={t("botPanel.voice.language")}
          value={bot.voiceLanguage ?? "auto"}
          options={languageOptions()}
          onValueChange={(language) => patch({ voiceLanguage: language })}
        />
      </ItemRow>
      <WindowPresence>{isAddingAVoice && <AddVoice key="add" forBot={{ name: bot.name, threadId: bot.threadId, use: ({ id }) => patch({ voices: { ...bot.voices, own: id } }) }} onClose={() => setAddingAVoice(false)} />}</WindowPresence>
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
    <Card label={t("botPanel.section.channels")} anchor="channels" action={<NotRefreshed of={{ value, failed, askAgain }} />}>
      {MESSENGER_PLATFORMS.map((platform) => {
        const name = MESSENGER_LABELS[platform];
        const logo = appLogo(platform);
        const app = value?.platforms.find((one) => one.platform === platform);
        const unread = !app && failed;
        const state = app && stateLine(app), problem = unread ? t("chatApps.loadFailed") : app?.state === "error" && state;
        const action = unread ? t("common.tryAgain") : t(!app || app.state === "not_connected" ? "placeSetup.connect" : "connectApps.manageApp");
        return (
          <div key={platform} data-panel-row={platform} className={cn(rowCls, "gap-2.5")}>
            <ServiceTile size={28} card={{ label: name, image: logo?.src, padded: logo?.padded }} />
            <RowText title={name} hint={problem ? <HintOrError error={problem} /> : state || "\u00a0"} />
            <span className={cn("inline-flex", !app && !unread && "invisible")}>
            <Button size="row" data-panel-action={platform} aria-label={`${action}: ${name}`}
              onClick={() => (unread ? void askAgain() : open(platform))} disabled={!app && !unread} className="min-w-20">
              <SteadyLabel words={actions}>{action}</SteadyLabel>
            </Button>
            </span>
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

export function DetailsTab({ bot }: { bot: Bot }) {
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
