import { useEffect, useState, type ReactNode } from "react";
import { Mic, MicOff, PhoneOff, X } from "../icons";

import { currentLink, useCall, type CallTrouble, type CallView } from "@/lib/call/link";
import { t } from "@/lib/i18n";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { liveCallChord } from "@/lib/live-call-media";
import { api, liveCallFromFrame, nextLiveCallLookup, useStore, type Action, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import type { LocaleKey } from "@/locales";
import { VOICE_COMPANIES } from "../../../../packages/shared/voice-services";
import { formatCallDuration } from "../../../../packages/shared/live-call";
import type { LiveClient } from "../../../../packages/shared/wire";
import { OpenSystemSettings } from "./OpenSystemSettings";
import { openKeySettings } from "./keys/key-focus";

const DEVICE_KEY = {
  ios: "call.live.device.ios",
  android: "call.live.device.android",
  desktop: "call.live.device.desktop",
  web: "call.live.device.web",
} as const satisfies Record<LiveClient, string>;

type Remedy = "retry" | "keys" | "mic";
const TROUBLES: Record<CallTrouble, { text: LocaleKey; remedy: Remedy; label: LocaleKey }> = {
  "nothing-set-up": { text: "call.trouble.nothingSetUp", remedy: "keys", label: "call.trouble.openVoiceSettings" },
  key: { text: "call.trouble.key", remedy: "keys", label: "call.trouble.checkKey" },
  network: { text: "call.trouble.network", remedy: "retry", label: "call.trouble.tryAgain" },
  "mic-refused": { text: "call.trouble.micRefused", remedy: "mic", label: "call.trouble.tryAgain" },
  "mic-missing": { text: "call.trouble.micMissing", remedy: "retry", label: "call.trouble.tryAgain" },
  allowance: { text: "call.trouble.allowance", remedy: "keys", label: "call.trouble.pickAnother" },
  service: { text: "call.trouble.service", remedy: "retry", label: "call.trouble.tryAgain" },
  busy: { text: "call.trouble.busy", remedy: "retry", label: "call.trouble.tryAgain" },
};

export async function hangUpRemoteCall(
  callId: string,
  since: number,
  dispatch: (action: Action) => void,
  request: typeof api = api,
): Promise<void> {
  try {
    await request("/api/voice/call/end", { method: "POST", body: JSON.stringify({ callId }) });
  } catch {
    try {
      const seq = nextLiveCallLookup();
      const answer = liveCallFromFrame(await request<unknown>("/api/voice/call"));
      if (answer) dispatch({ type: "liveCallLookup", call: answer.call, since, seq });
    } catch {
    }
  }
}

const BUTTON = "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium transition-colors";
const FRAME = "pointer-events-auto mx-5 mb-2 flex items-center gap-2 rounded-xl border bg-panel px-3 py-2 text-[13px] text-ink";

export function LiveCallBar({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const call = useCall();
  const server = state.liveCall;
  if (call?.botId === bot.id && call.threadId === bot.threadId) {
    return call.trouble ? <Trouble bot={bot} call={call} trouble={call.trouble} /> : <Running bot={bot} call={call} />;
  }
  if (!server || server.status === "ended" || server.botId !== bot.id || server.threadId !== bot.threadId) return null;
  return (
    <div role="status" className={cn(FRAME, "border-success/40")}>
      <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{t("call.live.onPhone", { name: bot.name, device: t(DEVICE_KEY[server.client]) })}</span>
      <HangUp onClick={() => void hangUpRemoteCall(server.callId, state.liveCallVersion, dispatch)} />
    </div>
  );
}

function Trouble({ bot, call, trouble }: { bot: Bot; call: CallView; trouble: CallTrouble }) {
  const { dispatch } = useStore();
  const { text, remedy, label } = TROUBLES[trouble];
  const service = call.service ? VOICE_COMPANIES[call.service].name : t("call.trouble.theService");
  const act = () => {
    if (remedy !== "keys") return currentLink()?.retry();
    currentLink()?.hangUp();
    dispatch(openKeySettings(call.service === "xai" || call.service === "openai" || call.service === "elevenlabs" ? call.service : call.service === "gemini" ? "geminiTts" : "deepgram"));
  };
  return (
    <div role="status" data-call-trouble={trouble} className={cn(FRAME, "border-transparent")}>
      <span className="min-w-0 flex-1 truncate">{t(text, { service, name: bot.name })}</span>
      {remedy === "mic" && <OpenSystemSettings pane="mic" />}
      <button type="button" className={cn(BUTTON, "bg-raised hover:bg-raised-hover")} onClick={act}>{t(label)}</button>
      <button type="button" aria-label={t("call.trouble.close")} className={cn(BUTTON, "text-ink-secondary hover:text-ink")} onClick={() => currentLink()?.hangUp()}>
        <X className="size-3.5" />
      </button>
    </div>
  );
}

function Running({ bot, call }: { bot: Bot; call: CallView }) {
  const spoken = call.turns.at(-1);
  const muteLabel = call.muted ? t("call.live.unmute") : t("call.live.mute");
  const muteChord = liveCallChord("mute", isMacPlatform());
  return (
    <div role="region" aria-label={t("call.live.with", { name: bot.name })} data-call-phase={call.phase} className={cn(FRAME, "border-success/40")}>
      <span className="size-2 shrink-0 animate-pulse rounded-full bg-success" aria-hidden />
      <span className="shrink-0 font-medium tabular-nums">{t("call.live.with", { name: bot.name })} · {call.startedAt ? <Clock since={call.startedAt} /> : t("call.live.connecting")}</span>
      {/* direction: rtl clips the oldest words (and puts the ellipsis) on the left; the text itself stays left-to-right. */}
      <span className={cn("min-w-0 flex-1 truncate text-left [direction:rtl]", spoken?.who === "person" ? "text-ink-tertiary" : "text-ink-secondary")}>
        <bdi dir="ltr">{spoken?.text}</bdi>
      </span>
      <button type="button" aria-pressed={call.muted} aria-label={muteLabel} aria-keyshortcuts={muteChord.aria} title={`${muteLabel} (${muteChord.text})`}
        className={cn(BUTTON, call.muted ? "bg-raised text-ink" : "text-ink-secondary hover:text-ink")} onClick={() => currentLink()?.mute(!call.muted)}>
        {call.muted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
      </button>
      <HangUp chord={liveCallChord("hangUp", isMacPlatform())} onClick={() => currentLink()?.hangUp()} />
    </div>
  );
}

function HangUp({ onClick, chord }: { onClick: () => void; chord?: { text: string; aria: string } }): ReactNode {
  const label = t("call.live.hangUp");
  return (
    <button type="button" aria-label={label} aria-keyshortcuts={chord?.aria} title={chord ? `${label} (${chord.text})` : label}
      className={cn(BUTTON, "bg-danger text-white hover:brightness-110")} onClick={onClick}>
      <PhoneOff className="size-3.5" /> <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return formatCallDuration((now - since) / 1_000);
}
