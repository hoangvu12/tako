import { type CSSProperties, type ReactNode } from "react";

import { PhoneOff, RotateCw, TriangleAlert, X } from "@/icons";
import { currentLink, type CallTrouble, type CallView } from "@/lib/call/link";
import { answerSwitch } from "@/lib/call/press";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { engineName } from "@/lib/limit-resets";
import { modelsPageHere, openSettings, openVoiceService } from "@/lib/open-settings";
import { providerName } from "@/lib/simple-model-menu";
import { phoneApp } from "@/lib/store-app";
import type { LocaleKey } from "@/locales";
import { useCallVoice } from "@/state/server-data/call-voice";
import { hangUpOnOtherDevice } from "@/state/server-data/other-device-call";
import { useStore, type Action, type Bot, type InstanceInfo } from "@/state/store";
import { VOICE_LANGUAGES } from "../../../../../../../packages/shared/voice-chat";
import type { PickedAiNotReady, PresetNeed } from "../../../../../../../packages/shared/voice-presets";
import type { LiveCallState, LiveClient } from "../../../../../../../packages/shared/wire";
import { openBotSettings } from "@/components/organisms/bot-panel/panel-link";
import { Pressable } from "@/components/atoms/Pressable";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import type { KeyId } from "@/components/organisms/keys/key-catalog";
import { openKeySettings } from "@/components/organisms/keys/key-focus";
import { downloadedSoFar, downloadSize, serviceName, type ServiceId } from "@/components/organisms/voice/choose/services";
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

function Notice({ bot, seat, foldingAway, nameShape, className, style, warns, text, detail, fix, last, ...marks }: Placed & {
  warns: boolean;
  text: string;
  detail?: string;
  fix?: { label: string; icon?: ReactNode; run(): void };
  last: ReactNode;
  "data-call-trouble"?: string;
}) {
  return (
    <CallShape seat={seat} nameShape={nameShape} foldingAway={foldingAway} className={className} style={style} role="status" shapeClassName={seat === "dock" ? "min-h-[52px] w-full flex-wrap justify-end gap-1.5 rounded-[26px] p-1.5" : "min-h-14 flex-wrap justify-end gap-1.5 rounded-[28px] p-2"} {...marks}>
      <CallFace bot={bot} size={40} />
      {warns && <TriangleAlert size={16} fill="currentColor" className="ml-1 shrink-0 text-warning" />}
      <span className={cn("min-w-0 flex-[1_1_120px] whitespace-normal pl-1 pr-1.5 text-[13px] leading-[18px] text-ink", !warns && "relative top-[0.5px]", detail !== undefined && "max-sm:basis-[200px]")}>{text}{detail !== undefined && <span data-call-notice-detail="" className="block min-h-[18px] tabular-nums text-ink-secondary">{detail}</span>}</span>
      <div data-call-notice-buttons="" className="flex min-w-0 items-center gap-1.5">
        {fix && <Pressable className={FIX} onClick={fix.run}>{fix.icon}<span className="truncate">{fix.label}</span></Pressable>}
        {last}
      </div>
    </CallShape>
  );
}

const closeButton = (run: () => void) => <RoundButton label={t("call.trouble.close")} onClick={run}><X size={18} /></RoundButton>;

type Remedy = "again" | "ai-sign-in" | "voice-settings" | "service-page" | "bot-language" | "key" | "microphone";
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
const SERVICE_NOT_REACHED: Told = { ...TROUBLES.network, text: "call.trouble.serviceAtStart" };
const CHAT_AWAY: Told = { ...TROUBLES["bot-away"], text: "call.trouble.chatAway" };
const NEVER_BEGAN: Told = { ...TROUBLES.network, text: "call.trouble.networkAtStart" };
const NO_LANGUAGE: Told = { text: "voice.call.noLanguage", remedy: "voice-settings", label: "call.trouble.openVoiceSettings" };
const NO_LANGUAGE_OF_THE_BOT: Told = { text: "voice.call.noLanguage", remedy: "bot-language", label: "voice.call.changeLanguage" };
const NO_MODEL: Told = { text: "voice.call.refusedModel", remedy: "service-page", label: "voice.call.changeModel" };
const ENGLISH_ONLY: Told = { ...NO_LANGUAGE, text: "voice.local.englishOnly" };
const AI_FAILED: Told = { ...TROUBLES.service, text: "call.trouble.aiFailed" };
const AI_SIGNED_OUT: Told = { text: "call.trouble.aiSignedOut", remedy: "ai-sign-in", label: "accounts.signIn" };
const IN_VOICE_SETTINGS = { remedy: "voice-settings", label: "call.trouble.openVoiceSettings" } as const;
const CANNOT_RUN: Told = { text: "call.trouble.cantRunOn", ...IN_VOICE_SETTINGS };
const AI_USED_UP: Told = { text: "call.trouble.aiUsedUp", ...IN_VOICE_SETTINGS };
const toldOfAi = ({ why }: NonNullable<CallView["failedThinker"]>): Told => why === "signed-out" ? AI_SIGNED_OUT : why === "used-up" ? AI_USED_UP : AI_FAILED;
const KEY_OF: Partial<Record<ServiceId, KeyId>> = { deepgram: "deepgram", gemini: "geminiTts", elevenlabs: "elevenlabs", openai: "openai", xai: "xai", groq: "groq", assemblyai: "assemblyAi" };

type DownloadNeed = Extract<PresetNeed, { kind: "download" }>;

const toldOfPickedAi = ({ lacks }: PickedAiNotReady, device: string | undefined): Told => lacks === "sign-in"
  ? { text: device ? "call.trouble.pickedAiSignedOutOn" : "call.trouble.pickedAiSignedOut", remedy: "ai-sign-in", label: "accounts.signIn" }
  : { text: device ? "call.trouble.pickedAiNotSetUpOn" : "call.trouble.pickedAiNotSetUp", remedy: "ai-sign-in", label: "keys.row.setUp" };

function nameOfPickedAi({ instanceId, engine }: PickedAiNotReady, instances: readonly InstanceInfo[]): string {
  const here = instances.find((instance) => instance.instanceId === instanceId);
  return here ? providerName(here) : engineName(engine);
}

function toldOfNeed(need: Exclude<PresetNeed, DownloadNeed>, device: string | undefined): Told {
  switch (need.kind) {
    case "key": return need.service === "own-server" ? TROUBLES["nothing-set-up"] : { text: "call.trouble.partKey", remedy: "service-page", label: "voice.key.add" };
    case "cannot-run": return CANNOT_RUN;
    case "engine": return need.notReady ? toldOfPickedAi(need.notReady, device) : need.why === "none-signed-in"
      ? { text: device ? "call.trouble.noAiOn" : "call.trouble.noAi", remedy: "ai-sign-in", label: "accounts.signIn" }
      : { text: "voice.parts.pickModel", ...IN_VOICE_SETTINGS };
    case "agent": return TROUBLES["nothing-set-up"];
  }
}

const SYSTEM_SETTINGS: Partial<Record<string, LocaleKey>> = { win32: "call.trouble.openWindowsSettings", darwin: "permissions.openSystemSettings" };

function DownloadNotice({ call, need, ...placed }: Placed & { call: CallView; need: DownloadNeed }) {
  const { dispatch } = useStore();
  const { voice, refusal, download, stop } = useCallVoice(call.threadId);
  const phase = voice?.phase ?? (need.isRunning ? "downloading" : "missing"), device = voice?.device ?? call.device;
  const close = closeButton(() => currentLink()?.hangUp());
  if (device && phase === "ready") {
    return <Notice {...placed} warns={false} data-call-voice="ready" text={t("call.trouble.onDeviceNow", { device })} detail={downloadSize(voice?.bytes ?? 0)}
      fix={{ label: t("call.callWith", { name: placed.bot.name }), run: () => currentLink()?.retry() }} last={close} />;
  }
  if (device && phase === "cannot-run") {
    return <Notice {...placed} warns data-call-voice="cannot-run" text={t(CANNOT_RUN.text, { device })}
      fix={{ label: t(IN_VOICE_SETTINGS.label), run: () => { currentLink()?.hangUp(); dispatch(openSettings("voice")); } }} last={close} />;
  }
  const soFar = voice && { done: String(Math.round(voice.received / 1_000_000)), size: downloadSize(voice.bytes) };
  if (phase === "downloading") {
    return <Notice {...placed} warns={false} data-call-voice="downloading" text={device ? t("call.trouble.downloadingTo", { device }) : t("call.trouble.downloading")}
      detail={refusal ?? (voice ? downloadedSoFar(voice.received, voice.bytes) : "")} fix={phoneApp() ? undefined : { label: t("voice.key.cancel"), run: stop }} last={close} />;
  }
  const stopped = !soFar ? "" : phase === "failed" ? t(voice.offline ? "voice.parts.downloadOffline" : "voice.parts.downloadFailed", soFar)
    : phase === "unfinished" ? t("voice.parts.downloadStopped", soFar) : t("voice.presets.toDownload", { size: soFar.size });
  const label = phase === "failed" ? "voice.parts.tryAgain" : phase === "unfinished" ? "voice.parts.resume" : "voice.local.download";
  return <Notice {...placed} warns data-call-voice={phase} text={!device ? t("call.trouble.notDownloaded") : t(phoneApp() ? "call.trouble.downloadThere" : "call.trouble.notOnDevice", { device })}
    detail={refusal ?? stopped} fix={phoneApp() ? undefined : { label: t(label), run: download }} last={close} />;
}

export function TroubleNotice({ call, trouble, ...told }: Placed & { call: CallView; trouble: CallTrouble }) {
  if (call.need?.kind === "download") return <DownloadNotice {...told} call={call} need={call.need} />;
  return <OtherTroubleNotice {...told} call={call} need={call.need} trouble={trouble} />;
}

function OtherTroubleNotice({ call, need, trouble, ...placed }: Placed & { call: CallView; need: Exclude<PresetNeed, DownloadNeed> | undefined; trouble: CallTrouble }) {
  const { state, dispatch } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const refused = call.refusedLanguage;
  const model = call.refusedModel;
  const chatRunsOn = placed.bot.tasks?.find(({ threadId }) => threadId === call.threadId)?.hostedOn;
  const { text, remedy, label: labelKey } = need && trouble !== "key-away" ? toldOfNeed(need, call.device) : call.failedThinker ? toldOfAi(call.failedThinker) : model ? NO_MODEL : refused ? (!call.service ? ENGLISH_ONLY : (placed.bot.voiceLanguage ?? "auto") !== "auto" ? NO_LANGUAGE_OF_THE_BOT : NO_LANGUAGE) : call.serviceLineLost ? (call.callId === undefined ? SERVICE_NOT_REACHED : SERVICE_LINE_LOST) : trouble === "network" && call.callId === undefined ? NEVER_BEGAN : trouble === "bot-away" && chatRunsOn ? CHAT_AWAY : TROUBLES[trouble];
  const label = labelKey && t(labelKey);
  const language = VOICE_LANGUAGES.find(([code]) => code === refused)?.[1] ?? refused ?? "";
  const failed = call.failedService ?? call.service, uses = model?.service ?? (need?.kind === "key" ? need.service : failed);
  const service = uses ? serviceName(uses) : t("call.trouble.theService");
  const ai = need?.kind === "engine" && need.notReady ? nameOfPickedAi(need.notReady, state.instances) : "";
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
    : remedy === "ai-sign-in" ? { label, run: () => leaveFor({ ...openSettings(modelsPageHere() || placed.bot.device ? "models" : "voice"), ...(chatRunsOn && call.device && { device: { id: chatRunsOn, name: call.device } }) }) }
    : remedy === "bot-language" ? { label, run: () => { currentLink()?.hangUp(); openBotSettings(dispatch, "voice", { botId: placed.bot.id }); } }
    : remedy === "key" ? { label, run: () => leaveFor(!failed ? openSettings("voice") : phoneApp() || !KEY_OF[failed] ? openVoiceService(failed) : openKeySettings(KEY_OF[failed])) }
    : { label, icon: <RotateCw size={13} aria-hidden="true" className="shrink-0" />, run: () => currentLink()?.retry() };
  return <Notice {...placed} warns data-call-trouble={trouble} text={call.failedThinker?.said ?? t(text, { service, ai, name: placed.bot.name, language, model: model?.name ?? "", device: call.device ?? "" })} fix={fix} last={closeButton(() => currentLink()?.hangUp())} />;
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

export function OtherDeviceNotice({ remote, ...placed }: Placed & { remote: LiveCallState }) {
  const { state, dispatch } = useStore();
  const onPhone = remote.client === "ios" || remote.client === "android";
  return (
    <Notice {...placed} warns={false} text={t("call.live.onPhone", { name: placed.bot.name, device: !onPhone && remote.calledFrom ? remote.calledFrom.name : t(DEVICE[remote.client]) })}
      last={<RoundButton label={t("call.live.hangUp")} look="danger" onClick={() => void hangUpOnOtherDevice(remote.callId, state.liveCallVersion, dispatch)}><PhoneOff size={18} /></RoundButton>} />
  );
}
