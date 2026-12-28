import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import { FOLLOW } from "@/hooks/use-arrival-flow";
import { useCall, type CallView } from "@/lib/call/link";
import { useCallAwaitingSwitch } from "@/lib/call/press";
import { cn } from "@/lib/cn";
import { registerDockRider, setDockRiderTiming } from "@/lib/composer-dock";
import { t } from "@/lib/i18n";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { openThread, useStore, type Bot, type Message } from "@/state/store";
import type { LiveCallState } from "../../../../../../../packages/shared/wire";
import { Icon } from "@/components/atoms/icons/Icon";
import { useMotionReduced } from "@/components/molecules/SheetMotion";
import { botColorOf, CallBar, CallFace } from "./CallBar";
import { OtherDeviceNotice, SwitchNotice, TroubleNotice } from "./CallNotice";
import { CallShape, ONTO_MESSAGE_BOX, shapeOf, type CallSeat, type Shape } from "./morph";
import { useAwaitedLine, useBarsPlace, useCallClock, useCallPlace, useShownCall, type CallPlace, type ShownCall } from "./shown-call";
import "./call.css";

function CallHere({ bot, call, bubbleStyle, ...placed }: { bot: Bot; call: CallView; bubbleStyle?: CSSProperties; seat: Exclude<CallSeat, "pill">; foldingAway: boolean; nameShape?: () => Shape | null; className?: string; style?: CSSProperties }) {
  return call.trouble ? <TroubleNotice bot={bot} call={call} trouble={call.trouble} {...placed} /> : <CallBar bot={bot} call={call} bubbleStyle={bubbleStyle} {...placed} />;
}

const IN_NAME = "absolute left-1/2 top-[calc(50%-28px)] z-10 w-max max-w-[calc(100cqw-2*max(var(--caption-room,0px)-0.75rem,0px))] -translate-x-1/2";
const UNDER_THE_TOP_ROW = "absolute left-1/2 top-[calc(100%+12px)] z-10 w-[min(412px,calc(100vw-32px))] -translate-x-1/2";
const ON_MESSAGE_BOX = "relative z-10 mb-2 min-h-[52px] shrink-0";

function useNoticeInBarsPlace(bot: Bot, shown: ShownCall | null, place: CallPlace | null): { switchFrom?: string; onOtherDevice: LiveCallState | null } {
  const { state } = useStore();
  const wanted = useCallAwaitingSwitch();
  const heldHere = useRef<string>(undefined);
  if (shown?.call.callId) heldHere.current = shown.call.callId;
  const onServer = state.liveCall;
  const remote = onServer && onServer.status !== "ended" && onServer.botId === bot.id && onServer.threadId === bot.threadId && onServer.callId !== heldHere.current ? onServer : null;
  const switchFrom = shown && place === "elsewhere" && wanted?.botId === bot.id && wanted.threadId === bot.threadId
    ? state.bots.find((other) => other.id === shown.call.botId)?.name
    : undefined;
  return { switchFrom, onOtherDevice: shown ? null : remote };
}

export function CallInName({ bot, bubbleStyle, children }: { bot: Bot; bubbleStyle?: CSSProperties; children: ReactNode }) {
  const name = useRef<HTMLDivElement>(null);
  const shown = useShownCall();
  const place = useCallPlace(bot, shown?.call);
  const noticesHere = useBarsPlace() === "name";
  const underTheTopRow = useMediaQuery(PHONE_LAYOUT, false);
  const className = underTheTopRow ? UNDER_THE_TOP_ROW : IN_NAME;
  const { switchFrom, onOtherDevice } = useNoticeInBarsPlace(bot, shown, place);
  const nameShape = () => {
    const pill = name.current?.querySelector("[data-chathead-group], [data-chathead-pill]");
    return pill ? shapeOf(pill, pill.querySelector("[data-chathead-pill] > :first-child") ?? pill.firstElementChild) : null;
  };
  const inName = shown && place === "name" ? <CallHere bot={bot} call={shown.call} bubbleStyle={bubbleStyle} seat="top" foldingAway={shown.foldingAway} nameShape={nameShape} className={className} />
    : !noticesHere ? null
    : switchFrom !== undefined ? <SwitchNotice bot={bot} from={switchFrom} seat="top" foldingAway={false} nameShape={nameShape} className={className} />
    : onOtherDevice ? <OtherDeviceNotice bot={bot} remote={onOtherDevice} seat="top" foldingAway={false} nameShape={nameShape} className={className} />
    : null;
  return (
    <div ref={name} className="relative flex min-w-0 max-w-full">
      <div inert={inName !== null && !underTheTopRow} className={cn("flex min-w-0 max-w-full", inName && !underTheTopRow && "invisible")}>{children}</div>
      {inName}
    </div>
  );
}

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
  const slot = useRef<HTMLDivElement>(null);
  const shown = useShownCall();
  const place = useCallPlace(bot, shown?.call);
  const noticesHere = useBarsPlace() === "message-box";
  const { switchFrom, onOtherDevice } = useNoticeInBarsPlace(bot, shown, place);
  const docked = shown && place === "message-box" ? shown : null;
  const onCall = docked !== null && !docked.foldingAway;
  const awaitsLine = useAwaitedLine(docked, messages);
  const noticeShown = !docked && noticesHere && (switchFrom !== undefined || onOtherDevice !== null);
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
  const placed = { bot, seat: "dock" as const, className: ON_MESSAGE_BOX, style: span ?? { left: 20, width: "calc(100% - 40px)" } };
  return (
    <>
      <div ref={slot} data-call-dock-slot="" data-open={onCall || awaitsLine || noticeShown ? "" : undefined} className="call-dock-slot pointer-events-auto relative flex flex-col justify-end">
        {docked ? <CallHere {...placed} call={docked.call} bubbleStyle={bubbleStyle} foldingAway={docked.foldingAway} />
          : !noticeShown ? null
          : switchFrom !== undefined ? <SwitchNotice {...placed} from={switchFrom} foldingAway={false} />
          : onOtherDevice && <OtherDeviceNotice {...placed} remote={onOtherDevice} foldingAway={false} />}
      </div>
      {shown && place === "over-picture" && createPortal(
        <CallHere bot={bot} call={shown.call} bubbleStyle={bubbleStyle} seat="dock" foldingAway={shown.foldingAway} className="fixed bottom-4 left-1/2 z-[71] min-h-[52px] w-[min(892px,calc(100vw-40px))] -translate-x-1/2" />,
        document.body,
      )}
    </>
  );
}

export function useWorkSaidAboveMessageBox(bot: Pick<Bot, "id" | "threadId" | "busy">): boolean {
  const call = useCall();
  const sinceCallIn = useRef<string>(undefined);
  if (call?.botId === bot.id && call.threadId === bot.threadId && !call.trouble) sinceCallIn.current = bot.threadId;
  else if (!bot.busy || sinceCallIn.current !== bot.threadId) sinceCallIn.current = undefined;
  return sinceCallIn.current !== undefined;
}

export function WorkAboveMessageBox({ onStop, children }: { onStop?: () => void; children: ReactNode }) {
  return (
    <div className="pointer-events-none relative h-0">
      <div data-call-work="" className="pointer-events-auto absolute bottom-2 left-1/2 flex h-8 max-w-[calc(100%-40px)] -translate-x-1/2 items-center rounded-full bg-composer pr-1.5">
        {children}
        {onStop && (
          <button type="button" onClick={onStop} className="ml-2 flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-2 text-[13px] leading-[18px] text-ink-secondary transition-colors hover:bg-ink/[0.08] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
            <span aria-hidden="true" className="size-2 rounded-[2px] bg-current" />
            {t("chat.stop")}
          </button>
        )}
      </div>
    </div>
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
