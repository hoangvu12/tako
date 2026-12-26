import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";

import { FOLLOW } from "@/hooks/use-arrival-flow";
import { useCall, type CallView } from "@/lib/call/link";
import { useCallAwaitingSwitch } from "@/lib/call/press";
import { registerDockRider, setDockRiderTiming } from "@/lib/composer-dock";
import { t } from "@/lib/i18n";
import { openThread, useStore, type Bot, type Message } from "@/state/store";
import type { LiveCallState } from "../../../../../../packages/shared/wire";
import { Icon } from "../../Icon";
import { useMotionReduced } from "../../ui/SheetMotion";
import { botColorOf, CallBar, CallFace } from "./CallBar";
import { OtherDeviceNotice, SwitchNotice, TroubleNotice } from "./CallNotice";
import { CallShape, ONTO_MESSAGE_BOX } from "./morph";
import { useAwaitedLine, useCallClock, useCallPlace, useShownCall } from "./shown-call";
import "./call.css";

function CallHere({ bot, call, bubbleStyle, ...placed }: { bot: Bot; call: CallView; bubbleStyle?: CSSProperties; foldingAway: boolean; className?: string; style?: CSSProperties }) {
  return call.trouble ? <TroubleNotice bot={bot} call={call} trouble={call.trouble} {...placed} /> : <CallBar bot={bot} call={call} bubbleStyle={bubbleStyle} {...placed} />;
}

const ON_MESSAGE_BOX = "absolute bottom-2 z-10 h-[52px]";

function useMessageBoxSpan(slot: RefObject<HTMLDivElement | null>, watching: boolean): { left: number; width: number } | null {
  const [span, setSpan] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = slot.current;
    const box = watching ? el?.parentElement?.querySelector(".composer-pill") : null;
    if (!el || !box) return setSpan(null);
    const measure = () => {
      const within = el.getBoundingClientRect(), of = box.getBoundingClientRect();
      setSpan((was) => (was && was.left === of.left - within.left && was.width === of.width ? was : { left: of.left - within.left, width: of.width }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(el);
    return () => observer.disconnect();
  }, [slot, watching]);
  return span;
}

export function CallOnMessageBox({ bot, bubbleStyle, messages }: { bot: Bot; bubbleStyle?: CSSProperties; messages: readonly Message[] }) {
  const { state } = useStore();
  const slot = useRef<HTMLDivElement>(null);
  const shown = useShownCall();
  const place = useCallPlace(bot, shown?.call);
  const wanted = useCallAwaitingSwitch();
  const heldHere = useRef<string>(undefined);
  if (shown?.call.callId) heldHere.current = shown.call.callId;
  const onServer = state.liveCall;
  const onOtherDevice = !shown && onServer && onServer.status !== "ended" && onServer.botId === bot.id && onServer.threadId === bot.threadId && onServer.callId !== heldHere.current ? onServer : null;
  const switchFrom = shown && place === "elsewhere" && wanted?.botId === bot.id && wanted.threadId === bot.threadId
    ? state.bots.find((other) => other.id === shown.call.botId)?.name
    : undefined;
  const docked = shown && place === "message-box" ? shown : null;
  const onCall = docked !== null && !docked.foldingAway;
  const awaitsLine = useAwaitedLine(docked, messages);
  const noticeShown = !docked && (switchFrom !== undefined || onOtherDevice !== null);
  const span = useMessageBoxSpan(slot, docked !== null || noticeShown);
  const reduced = useMotionReduced();
  useLayoutEffect(() => {
    const room = slot.current;
    if (!room || reduced) return;
    return registerDockRider(room, room.offsetHeight, ONTO_MESSAGE_BOX);
  }, [reduced]);
  useLayoutEffect(() => {
    if (slot.current) setDockRiderTiming(slot.current, onCall ? ONTO_MESSAGE_BOX : FOLLOW);
  }, [onCall]);
  const placed = { bot, className: ON_MESSAGE_BOX, style: span ?? { left: 20, right: 20 } };
  return (
    <>
      <div ref={slot} data-call-dock-slot="" data-open={onCall || awaitsLine || noticeShown ? "" : undefined} className="call-dock-slot pointer-events-auto relative">
        {docked ? <CallHere {...placed} call={docked.call} bubbleStyle={bubbleStyle} foldingAway={docked.foldingAway} />
          : !noticeShown ? null
          : switchFrom !== undefined ? <SwitchNotice {...placed} from={switchFrom} foldingAway={false} />
          : onOtherDevice && <OtherDeviceNotice {...placed} remote={onOtherDevice} foldingAway={false} />}
      </div>
      {shown && place === "over-picture" && createPortal(
        <CallHere bot={bot} call={shown.call} bubbleStyle={bubbleStyle} foldingAway={shown.foldingAway} className="fixed bottom-4 left-1/2 z-[71] h-[52px] w-[min(892px,calc(100vw-40px))] -translate-x-1/2" />,
        document.body,
      )}
    </>
  );
}

export function CallElsewhere({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const shown = useShownCall();
  const place = useCallPlace(bot, shown?.call);
  const clock = useCallClock(place === "elsewhere" ? shown?.call.startedAt : undefined);
  const onCall = shown && state.bots.find((other) => other.id === shown.call.botId);
  if (!shown || !onCall || place !== "elsewhere") return null;
  const label = t("call.backTo", { name: onCall.name });
  return (
    <CallShape seat="pill" foldingAway={shown.foldingAway} className="relative flex shrink-0" shapeClassName="h-10" data-flat="">
      <button type="button" data-call-back="" aria-label={label} title={label} onClick={() => openThread(dispatch, { botId: shown.call.botId, threadId: shown.call.threadId }, state)}
        className="flex h-10 items-center gap-2 rounded-full pl-2 pr-3.5 text-[13px] font-medium leading-[18px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
        <span className="flex shrink-0" style={{ color: botColorOf(onCall) }}><Icon name="waveform" variant="filled" size={13} /></span>
        <CallFace bot={onCall} size={24} />
        {clock && <span className="relative top-[0.5px] tabular-nums">{clock}</span>}
      </button>
    </CallShape>
  );
}

export function useBotOnCall(botId: string, onServer: LiveCallState | null): boolean {
  const here = useCall();
  if (here?.botId === botId && here.phase !== "trouble") return true;
  return onServer?.botId === botId && onServer.status !== "ended";
}

type OnCallMarkProps = { size: "tile" } | { size: "icon"; bot: Pick<Bot, "color"> } | { size: "row"; bot: Pick<Bot, "color">; since?: number };

export function OnCallMark(mark: OnCallMarkProps) {
  const here = useCall()?.startedAt;
  const clock = useCallClock(mark.size === "row" ? here ?? mark.since : undefined);
  if (mark.size === "tile") return <Icon name="waveform" variant="filled" size={9} />;
  const color = botColorOf(mark.bot);
  if (mark.size === "icon") return <span role="img" aria-label={t("call.onCall")} data-testid="live-call-badge" className="flex" style={{ color }}><Icon name="waveform" variant="filled" size={12} /></span>;
  return (
    <span role="img" aria-label={t("call.onCall")} title={t("call.onCall")} data-testid="live-call-badge" style={{ color, backgroundColor: `color-mix(in srgb, ${color} 18%, transparent)` }}
      className="flex h-5 shrink-0 items-center gap-1 rounded-full pl-1.5 pr-[7px] text-[12px] font-medium leading-4 tabular-nums">
      <Icon name="waveform" variant="filled" size={11} />
      {clock}
    </span>
  );
}
