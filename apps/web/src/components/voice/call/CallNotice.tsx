import { type CSSProperties, type ReactNode } from "react";

import { PhoneOff, RotateCw, TriangleAlert, X } from "../../../icons";
import { currentLink, type CallTrouble, type CallView } from "@/lib/call/link";
import { answerSwitch } from "@/lib/call/press";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { openSettings, openVoiceService } from "@/lib/open-settings";
import { phoneApp } from "@/lib/store-app";
import type { LocaleKey } from "@/locales";
import { api, liveCallFromFrame, nextLiveCallLookup, useStore, type Action, type Bot } from "@/state/store";
import { VOICE_LANGUAGES } from "../../../../../../packages/shared/voice-chat";
import { VOICE_COMPANIES } from "../../../../../../packages/shared/voice-services";
import type { LiveCallState, LiveClient } from "../../../../../../packages/shared/wire";
import { openBotSettings } from "../../bot-panel/panel-link";
import { useDesktopCapabilities } from "../../DesktopCapabilities";
import { openKeySettings } from "../../keys/key-focus";
import { CallFace, RoundButton } from "./CallBar";
import { CallShape, type CallSeat, type Shape } from "./morph";
import "./call.css";

interface Placed {
  bot: Bot;
  seat: Exclude<CallSeat, "pill">;
  foldingAway: boolean;
  nameShape?: () => Shape | null;
  className?: string;
  style?: CSSProperties;
}

const FIX = "flex h-10 min-w-0 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium leading-[18px] text-app transition-[filter] hover:brightness-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";

function Notice({ bot, seat, foldingAway, nameShape, className, style, warns, text, fix, last, ...marks }: Placed & {
  warns: boolean;
  text: string;
  fix?: { label: string; icon?: ReactNode; run(): void };
  last: ReactNode;
  "data-call-trouble"?: string;
}) {
  return (
    <CallShape seat={seat} nameShape={nameShape} foldingAway={foldingAway} className={className} style={style} role="status" shapeClassName={seat === "dock" ? "min-h-[52px] w-full flex-wrap justify-end gap-1.5 rounded-[26px] p-1.5" : "min-h-14 flex-wrap justify-end gap-1.5 rounded-[28px] p-2"} {...marks}>
      <CallFace bot={bot} size={40} />
      {warns && <TriangleAlert size={16} fill="currentColor" className="ml-1 shrink-0 text-warning" />}
      <span className={cn("min-w-0 flex-[1_1_120px] whitespace-normal pl-1 pr-1.5 text-[13px] leading-[18px] text-ink", !warns && "relative top-[0.5px]")}>{text}</span>
      <div data-call-notice-buttons="" className="flex min-w-0 items-center gap-1.5">
        {fix && <button type="button" className={FIX} onClick={fix.run}>{fix.icon}<span className="truncate">{fix.label}</span></button>}
        {last}
      </div>
    </CallShape>
  );
}

const closeButton = (run: () => void) => <RoundButton label={t("call.trouble.close")} onClick={run}><X size={18} /></RoundButton>;

type Remedy = "again" | "voice-settings" | "service-page" | "bot-language" | "key" | "microphone";
type Told = { text: LocaleKey } & ({ remedy: Remedy; label: LocaleKey } | { remedy?: undefined; label?: undefined });
const TROUBLES: Record<CallTrouble, Told> = {
  "nothing-set-up": { text: "call.trouble.nothingSetUp", remedy: "voice-settings", label: "call.trouble.openVoiceSettings" },
  key: { text: "call.trouble.key", remedy: "key", label: "call.trouble.checkKey" },
  network: { text: "call.trouble.network", remedy: "again", label: "call.trouble.tryAgain" },
  "mic-refused": { text: "call.trouble.micRefused", remedy: "microphone", label: "call.trouble.tryAgain" },
  "mic-missing": { text: "call.trouble.micMissing", remedy: "again", label: "call.trouble.tryAgain" },
  allowance: { text: "call.trouble.allowance", remedy: "voice-settings", label: "call.trouble.pickAnother" },
  service: { text: "call.trouble.service", remedy: "again", label: "call.trouble.tryAgain" },
  busy: { text: "call.trouble.busy", remedy: "again", label: "call.trouble.tryAgain" },
  gone: { text: "call.trouble.gone" },
  "bot-away": { text: "otherDevice.unreachable", remedy: "again", label: "call.trouble.tryAgain" },
  "key-away": { text: "call.trouble.keyAway", remedy: "again", label: "call.trouble.tryAgain" },
  "home-away": { text: "call.trouble.homeAway", remedy: "again", label: "call.trouble.tryAgain" },
  "bot-moving": { text: "call.trouble.botMoving", remedy: "again", label: "call.trouble.tryAgain" },
  "not-ready": { text: "call.trouble.notReady", remedy: "again", label: "call.trouble.tryAgain" },
  "signed-out": { text: "call.trouble.signedOut" },
  ended: { text: "call.trouble.ended" },
  "app-failed": { text: "call.trouble.app" },
};
const SERVICE_LINE_LOST: Told = { ...TROUBLES.network, text: "call.trouble.serviceLine" };
const CHAT_AWAY: Told = { ...TROUBLES["bot-away"], text: "call.trouble.chatAway" };
const NEVER_BEGAN: Told = { ...TROUBLES.network, text: "call.trouble.networkAtStart" };
const NO_LANGUAGE: Told = { text: "voice.call.noLanguage", remedy: "voice-settings", label: "call.trouble.openVoiceSettings" };
const NO_LANGUAGE_OF_THE_BOT: Told = { text: "voice.call.noLanguage", remedy: "bot-language", label: "voice.call.changeLanguage" };
const NO_MODEL: Told = { text: "voice.call.refusedModel", remedy: "service-page", label: "voice.call.changeModel" };
const ENGLISH_ONLY: Told = { ...NO_LANGUAGE, text: "voice.local.englishOnly" };
const KEY_OF = { deepgram: "deepgram", gemini: "geminiTts", elevenlabs: "elevenlabs", openai: "openai", xai: "xai" } as const;
const SYSTEM_SETTINGS: Partial<Record<string, LocaleKey>> = { win32: "call.trouble.openWindowsSettings", darwin: "permissions.openSystemSettings" };

export function TroubleNotice({ call, trouble, ...placed }: Placed & { call: CallView; trouble: CallTrouble }) {
  const { dispatch } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const refused = call.refusedLanguage;
  const model = call.refusedModel;
  const chatRunsElsewhere = placed.bot.tasks?.some(({ threadId, hostedOn }) => threadId === call.threadId && hostedOn !== undefined);
  const { text, remedy, label: labelKey } = model ? NO_MODEL : refused ? (!call.service ? ENGLISH_ONLY : (placed.bot.voiceLanguage ?? "auto") !== "auto" ? NO_LANGUAGE_OF_THE_BOT : NO_LANGUAGE) : call.serviceLineLost ? SERVICE_LINE_LOST : trouble === "network" && call.callId === undefined ? NEVER_BEGAN : trouble === "bot-away" && chatRunsElsewhere ? CHAT_AWAY : TROUBLES[trouble];
  const label = labelKey && t(labelKey);
  const language = VOICE_LANGUAGES.find(([code]) => code === refused)?.[1] ?? refused ?? "";
  const uses = model?.service ?? call.service;
  const service = uses ? VOICE_COMPANIES[uses].name : t("call.trouble.theService");
  const openSystem = window.takoDesktop?.permOpenSettings;
  const systemLabel = remedy === "microphone" && openSystem ? SYSTEM_SETTINGS[capabilities.host?.platform ?? ""] : undefined;
  const leaveFor = (action: Action) => {
    currentLink()?.hangUp();
    dispatch(action);
  };
  const fix = !label ? undefined : systemLabel
    ? { label: t(systemLabel), run: () => void openSystem!("mic").catch(() => {}) }
    : remedy === "voice-settings" ? { label, run: () => leaveFor(openSettings("voice")) }
    : remedy === "service-page" && uses ? { label, run: () => leaveFor(openVoiceService(uses)) }
    : remedy === "bot-language" ? { label, run: () => { currentLink()?.hangUp(); openBotSettings(dispatch, "voice", { botId: placed.bot.id }); } }
    : remedy === "key" ? { label, run: () => leaveFor(!call.service ? openSettings("voice") : phoneApp() ? openVoiceService(call.service) : openKeySettings(KEY_OF[call.service])) }
    : { label, icon: <RotateCw size={13} aria-hidden="true" className="shrink-0" />, run: () => currentLink()?.retry() };
  return <Notice {...placed} warns data-call-trouble={trouble} text={t(text, { service, name: placed.bot.name, language, model: model?.name ?? "", device: call.device ?? "" })} fix={fix} last={closeButton(() => currentLink()?.hangUp())} />;
}

export function SwitchNotice({ from, ...placed }: Placed & { from: string }) {
  return (
    <Notice {...placed} warns={false} text={t("voice.call.switch", { from, to: placed.bot.name })}
      fix={{ label: t("call.callWith", { name: placed.bot.name }), run: () => answerSwitch(true) }} last={closeButton(() => answerSwitch(false))} />
  );
}

const DEVICE = {
  ios: "call.live.device.ios",
  android: "call.live.device.android",
  desktop: "call.live.device.desktop",
  web: "call.live.device.web",
} as const satisfies Record<LiveClient, LocaleKey>;

async function hangUpRemoteCall(callId: string, since: number, dispatch: (action: Action) => void): Promise<void> {
  try {
    await api("/api/voice/call/end", { method: "POST", body: JSON.stringify({ callId }) });
  } catch {
    try {
      const seq = nextLiveCallLookup();
      const answer = liveCallFromFrame(await api<unknown>("/api/voice/call"));
      if (answer) dispatch({ type: "liveCallLookup", call: answer.call, since, seq });
    } catch {
    }
  }
}

export function OtherDeviceNotice({ remote, ...placed }: Placed & { remote: LiveCallState }) {
  const { state, dispatch } = useStore();
  const onPhone = remote.client === "ios" || remote.client === "android";
  return (
    <Notice {...placed} warns={false} text={t("call.live.onPhone", { name: placed.bot.name, device: !onPhone && remote.calledFrom ? remote.calledFrom.name : t(DEVICE[remote.client]) })}
      last={<RoundButton label={t("call.live.hangUp")} look="danger" onClick={() => void hangUpRemoteCall(remote.callId, state.liveCallVersion, dispatch)}><PhoneOff size={18} /></RoundButton>} />
  );
}
