import { useRef, type ReactNode } from "react";

import { Pressable } from "@/components/atoms/Pressable";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Icon } from "@/components/atoms/icons/Icon";
import { botColorOf, CallBar, CallFace, RoundButton } from "@/components/organisms/voice/call/CallBar";
import { OtherDeviceNotice, SwitchNotice, TroubleNotice } from "@/components/organisms/voice/call/CallNotice";
import { CallShape } from "@/components/organisms/voice/call/morph";
import { useCallClock, useShownCall, type ShownCall } from "@/components/organisms/voice/call/shown-call";
import { serviceName } from "@/components/organisms/voice/choose/services";
import { currentLink, isOver, type CallTarget } from "@/lib/call/link";
import { useCallAwaitingSwitch } from "@/lib/call/press";
import { t } from "@/lib/i18n";
import { phoneVoice } from "@/lib/voice-input/device";
import { useStore, type Bot } from "@/state/store";
import { PhoneOff, RotateCw, X } from "../../icons";
import { usePlatform } from "../platform";

const hangUp = () => currentLink()?.hangUp();

const hangUpButton = () => <RoundButton label={t("call.live.hangUp")} look="danger" onClick={hangUp}><PhoneOff size={18} /></RoundButton>;

function PhoneCallCard({ bot, foldingAway, text, fix, last, ...state }: {
  bot: Bot;
  foldingAway: boolean;
  text: string;
  fix: { label: string; icon?: ReactNode; run(): void };
  last: ReactNode;
  "data-call-phase"?: "paused";
  "data-call-trouble"?: "mic-refused" | "network";
}) {
  return (
    <CallShape seat="dock" foldingAway={foldingAway} role="status" {...state}>
      <CallFace bot={bot} size={40} />
      <span data-phone-call-says="">{text}</span>
      {last}
      <Pressable data-phone-call-fix="" onClick={fix.run}>{fix.icon}{fix.label}</Pressable>
    </CallShape>
  );
}

function CallInThisChat({ bot, shown: { call, foldingAway } }: { bot: Bot; shown: ShownCall }) {
  const platform = usePlatform();
  if (call.phase === "paused") {
    return <PhoneCallCard bot={bot} foldingAway={foldingAway} data-call-phase="paused" text={t("call.paused")} fix={{ label: t("call.resume"), run: () => currentLink()?.resume() }} last={hangUpButton()} />;
  }
  const tryAgain = { label: t("call.trouble.tryAgain"), icon: <RotateCw size={15} aria-hidden="true" />, run: () => currentLink()?.retry() };
  const close = <RoundButton label={t("call.trouble.close")} onClick={hangUp}><X size={18} /></RoundButton>;
  if (call.trouble === "mic-refused") {
    const openPhoneSettings = phoneVoice()?.openSettings;
    const fix = openPhoneSettings ? { label: t("call.trouble.allowMicrophone"), run: () => {
      const back = platform.onResume?.(() => { back?.(); currentLink()?.retry(); });
      void openPhoneSettings().catch(() => {});
    } } : tryAgain;
    return <PhoneCallCard bot={bot} foldingAway={foldingAway} data-call-trouble="mic-refused" text={t("call.trouble.micRefused")} fix={fix} last={close} />;
  }
  if (call.trouble === "network") {
    const service = call.serviceLineLost && (call.failedService ?? call.service), neverBegan = call.callId === undefined;
    return <PhoneCallCard bot={bot} foldingAway={foldingAway} data-call-trouble="network" text={service ? t(neverBegan ? "call.trouble.serviceAtStart" : "call.trouble.serviceLine", { service: serviceName(service) }) : t(neverBegan ? "call.trouble.homeComputerAtStart" : "call.trouble.homeComputer")} fix={tryAgain} last={close} />;
  }
  if (call.trouble) return <TroubleNotice bot={bot} call={call} trouble={call.trouble} seat="dock" foldingAway={foldingAway} />;
  return <CallBar bot={bot} call={call} seat="dock" foldingAway={foldingAway} />;
}

function CallBackPill({ shown: { call, foldingAway }, onOpenChat }: { shown: ShownCall; onOpenChat(botId: string): void }) {
  const { state } = useStore();
  const clock = useCallClock(call.startedAt);
  const onCall = state.bots.find((bot) => bot.id === call.botId);
  if (!onCall || isOver(call)) return null;
  const label = t("call.backTo", { name: onCall.name });
  return (
    <CallShape seat="pill" foldingAway={foldingAway} className="mx-auto w-fit max-w-full">
      <Pressable data-call-back="" aria-label={label} onClick={() => onOpenChat(onCall.id)} className="mobile-press flex h-10 min-w-0 items-center gap-2 rounded-full pl-2 pr-1 text-[15px] font-medium leading-5 text-ink">
        <BotAvatar bot={onCall} size={24} state="idle" animated={false} label="" />
        <span className="min-w-0 truncate">{onCall.name}</span>
        <span className="flex shrink-0" style={{ color: botColorOf(onCall) }}><Icon name="waveform" variant="filled" size={15} /></span>
        {clock && <span className="shrink-0 font-normal tabular-nums text-ink-secondary">{clock}</span>}
      </Pressable>
      {hangUpButton()}
    </CallShape>
  );
}

export function PhoneCallInChat({ bot, onOpenChat }: { bot: Bot; onOpenChat(botId: string): void }) {
  const { state } = useStore();
  const shown = useShownCall();
  const wanted = useCallAwaitingSwitch();
  const heldHere = useRef<string>(undefined);
  if (shown?.call.callId) heldHere.current = shown.call.callId;
  const isThisChat = (place: CallTarget) => place.botId === bot.id && place.threadId === bot.threadId;
  const onServer = state.liveCall;
  const remote = onServer && onServer.status !== "ended" && isThisChat(onServer) && onServer.callId !== heldHere.current ? onServer : null;
  const here = shown !== null && isThisChat(shown.call);
  const from = shown && !here && wanted && isThisChat(wanted) ? state.bots.find((other) => other.id === shown.call.botId)?.name : undefined;
  const call = shown && here ? <CallInThisChat bot={bot} shown={shown} />
    : shown && from !== undefined ? <SwitchNotice bot={bot} from={from} seat="dock" foldingAway={false} />
    : shown ? <CallBackPill shown={shown} onOpenChat={onOpenChat} />
    : remote ? <OtherDeviceNotice bot={bot} remote={remote} seat="dock" foldingAway={false} />
    : null;
  if (!call) return null;
  return <div data-phone-call="" className="pointer-events-auto absolute inset-x-4 top-[calc(var(--m-safe-top)+52px)] z-30">{call}</div>;
}

export function PhoneCallOnHome({ top, onOpenChat }: { top: string; onOpenChat(botId: string): void }) {
  const shown = useShownCall();
  if (!shown) return null;
  return (
    <div data-phone-call="" className="pointer-events-auto absolute inset-x-4 z-10" style={{ top }}>
      <CallBackPill shown={shown} onOpenChat={onOpenChat} />
    </div>
  );
}
