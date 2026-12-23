import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import { useReducedMotion } from "motion/react";
import { ArrowUp, ArrowUpRight, Plus, X } from "../../icons";
import { randomUuid } from "@/lib/random-uuid";
import { useRowMoments } from "../rows";
import { say } from "../say";
import { usePointerRegion } from "../shared";
import type { AmbientBot, AmbientSnapshot } from "../types";
import { Hint } from "./Hint";
import { LevelMark } from "./LevelMark";
import { bump, CLOSE_MS, nod, shake, ZOOM, type Seat } from "./motion";
import { newTalk, rememberArrivals, talkRows, type Talk } from "./talk";
import { TalkList } from "./TalkList";
import type { PointBarBridge, PointPick, PointPlaceDip, PointState } from "./types";
import { useBarSize } from "./useBarSize";

const CHAT_WIDTH = 625 / ZOOM;
const HAPPY_MS = 900;
const iconsOf = (picks: readonly PointPick[]) => [...new Set(picks.flatMap(({ icon }) => icon ?? []))];
const seatOf = (element: Element): Seat => element.getBoundingClientRect();

export function Point({ bridge }: { bridge: PointBarBridge }) {
  const [snapshot, setSnapshot] = useState<AmbientSnapshot | null>(null);
  const [state, setState] = useState<PointState | null>(null);
  useEffect(() => {
    const offs = [bridge.onBots(setSnapshot), bridge.onState(setState)];
    bridge.ready();
    return () => { for (const off of offs) off(); };
  }, [bridge]);
  const place = state?.place;
  const bot = snapshot?.bots.find(({ id }) => id === state?.botId);
  if (!snapshot || !state?.opening || !place || !bot) return null;
  return <Opened key={state.opening} bridge={bridge} snapshot={snapshot} state={state} place={place} bot={bot} />;
}

function Opened({ bridge, snapshot, state, place, bot }: { bridge: PointBarBridge; snapshot: AmbientSnapshot; state: PointState; place: PointPlaceDip; bot: AmbientBot }) {
  const { labels, bots } = snapshot, { picks, isPointing, isClosing } = state;
  const reduced = useReducedMotion() === true;
  useEffect(() => {
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(bridge.placeDrawn); });
    return () => cancelAnimationFrame(frame);
  }, [bridge, place]);
  const shell = useRef<HTMLDivElement>(null), face = useRef<HTMLSpanElement>(null), field = useRef<HTMLTextAreaElement>(null);
  const seats = useRef<{ words: Seat; face: Seat | null } | null>(null);
  const [text, setText] = useState("");
  const [talks, setTalks] = useState<Readonly<Record<string, Talk>>>({});
  const isChat = Object.keys(talks).length > 0;
  const { size, measure } = useBarSize(isChat ? "" : text, !picks.length, place.bar.right - place.bar.x);
  const [barHeight, setBarHeight] = useState(0);
  const { height: chatHeight, content } = useHeight();
  const { sent: answered, markSent } = useRowMoments(bots);
  const canSend = Boolean(text.trim() || picks.length);
  const message = say(labels, "pointMessage", { name: bot.name });

  usePointerRegion(bridge, (x, y) => {
    const at = shell.current!.getBoundingClientRect();
    return x >= at.left && x < at.right && y >= at.top && y < at.bottom;
  }, () => {}, () => {});
  useEffect(() => (reduced ? undefined : bridge.onShake(() => { shake(shell.current!); })), [bridge, reduced]);
  useEffect(() => {
    if (!isClosing) return;
    const timer = setTimeout(bridge.gone, reduced ? 0 : CLOSE_MS);
    return () => clearTimeout(timer);
  }, [bridge, isClosing, reduced]);
  useLayoutEffect(() => {
    const focus = () => field.current?.focus({ preventScroll: true });
    focus();
    const focusIfNone = () => { if (document.activeElement === document.body) focus(); };
    window.addEventListener("focus", focus);
    window.addEventListener("keydown", focusIfNone);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("keydown", focusIfNone);
    };
  }, [isChat]);

  const newestPick = useHighest(picks.at(-1)?.id ?? 0);
  const isHappy = useMomentAfter(newestPick, HAPPY_MS);
  useEffect(() => { if (newestPick && face.current && !reduced) nod(face.current); }, [newestPick, reduced]);
  const firstBot = useRef(bot.id);
  useEffect(() => {
    if (firstBot.current === bot.id) return;
    firstBot.current = "";
    if (face.current && !reduced) bump(face.current);
  }, [bot.id, reduced]);

  useEffect(() => setTalks((was) => {
    const talk = was[bot.id], next = talk && rememberArrivals(talk, bot.chat ?? []);
    return next === talk ? was : { ...was, [bot.id]: next! };
  }), [bot.id, bot.chat]);

  const switchBot = (step: number) => bridge.bot(bots[(bots.indexOf(bot) + step + bots.length) % bots.length]!.id);
  const send = () => {
    if (!canSend || isClosing) return;
    seats.current = { words: seatOf(field.current!), face: isChat ? null : seatOf(face.current!) };
    const sent = { id: randomUuid(), text: text.trim() || say(labels, "pointAsk"), icons: iconsOf(picks), hasLostPicks: false, isSent: true, hasArrived: false };
    setTalks((was) => {
      const talk = was[bot.id] ?? newTalk(bot);
      return { ...was, [bot.id]: { ...talk, sent: [...talk.sent, { ...sent, belowRowId: talkRows(bot.chat ?? [], talk).at(-1)?.id }] } };
    });
    if (!isChat) setBarHeight(size.height * ZOOM);
    setText("");
    void bridge.send({ id: sent.id, botId: bot.id, threadId: bot.threadId, text }).then(({ picks: read, hasLostPicks, isSent }) => setTalks((was) => {
      const talk = was[bot.id]!;
      return { ...was, [bot.id]: { ...talk, sent: talk.sent.map((each) => (each.id === sent.id ? { ...each, icons: iconsOf(read), hasLostPicks, isSent } : each)) } };
    }));
  };
  const takeFlightStart = useCallback(() => {
    const taken = seats.current;
    seats.current = null;
    return taken;
  }, []);

  useKeys({
    onTab: switchBot,
    held: (keys) => { if (isPointing) bridge.held(keys); },
    isSpaceFree: isPointing && !text,
  });
  const onFieldKey = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  };
  const input = { field, text, message, onText: setText, onKeyDown: onFieldKey };
  const sendButton = (
    <button type="button" className="point-round point-send" data-shown={canSend || undefined} disabled={!canSend} aria-label={say(labels, "send")} onClick={send}>
      <ArrowUp size={16} strokeWidth={2} aria-hidden />
    </button>
  );
  const width = isClosing ? 280 : isChat ? CHAT_WIDTH : size.width, height = isClosing ? 48 : isChat ? chatHeight : size.height;
  const { up } = isChat ? place.chat : place.bar;
  const edge = up === place.bar.up ? place.bar.fixedEdge : place.bar.fixedEdge + (up ? barHeight : -barHeight);

  return (
    <div
      className="point"
      data-dark={state.isDark || undefined}
      data-chat={isChat || undefined}
      data-closing={isClosing || undefined}
      data-up={up || undefined}
      style={{ "--bright": bot.ink, "--zoom": ZOOM, left: isChat ? place.chat.x : place.bar.x, top: edge } as CSSProperties}
      onMouseDown={keepsFocus}
    >
      <div ref={measure} className="point-measure" aria-hidden>{`${text}\u200b`}</div>
      <div ref={shell} className="point-shell" role="dialog" aria-label={message} style={{ width, height }}>
        {!isChat && (
          <div className="point-bar" data-stacked={size.isStacked || undefined}>
            <Field {...input} width={size.isStacked ? size.width - 32 : undefined}
              hints={[message, say(labels, picks.length ? "pointMore" : "pointTeach"), say(labels, "pointTab")]} cycles={isPointing} />
            <button type="button" className="point-bot" title={say(labels, "pointSwitch")} aria-label={say(labels, "pointSwitch")} onClick={() => switchBot(1)}>
              <span ref={face}><LevelMark key={bot.id} bot={bot} state={isHappy ? "happy" : "idle"} awake /></span>
            </button>
            {sendButton}
          </div>
        )}
        {isChat && (
          <div ref={content} className="point-chat" style={{ maxHeight: place.chat.height / ZOOM }}>
            <header className="point-head">
              <button type="button" className="point-corner" title={say(labels, "pointClose")} aria-label={say(labels, "pointClose")} onClick={() => bridge.close()}><X size={14} strokeWidth={2} aria-hidden /></button>
              <button type="button" className="point-who" title={say(labels, "pointSwitch")} onClick={() => switchBot(1)}>
                <span ref={face}><LevelMark key={bot.id} bot={bot} state={isHappy ? "happy" : "idle"} awake /></span>{bot.name}
              </button>
              <button type="button" className="point-corner" title={say(labels, "openShort")} aria-label={say(labels, "open", { name: bot.name })} onClick={() => bridge.openChat()}><ArrowUpRight size={14} strokeWidth={2} aria-hidden /></button>
            </header>
            <TalkList
              key={bot.id}
              bot={bot}
              labels={labels}
              talk={talks[bot.id] ?? { newestAtFirstSend: Infinity, sent: [] }}
              takeFlightStart={takeFlightStart}
              wasJustAnswered={answered.has(bot.id)}
              onAct={(act) => { if (act.kind === "allow" || act.kind === "deny" || act.kind === "answer") markSent(bot); bridge.act(act); }}
              onOpen={() => bridge.openChat()}
              onLink={bridge.openLink}
            />
            <div className="point-dock">
              <button type="button" className="point-round point-plus" data-on={isPointing || undefined} title={say(labels, "pointAgain")} aria-label={say(labels, "pointAgain")} onClick={() => bridge.pointAgain()}><Plus size={16} strokeWidth={2} aria-hidden /></button>
              <Field {...input} hints={[message]} cycles={false} />
              {sendButton}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({ field, text, message, onText, onKeyDown, width, hints, cycles }: {
  field: RefObject<HTMLTextAreaElement | null>; text: string; message: string; onText: (text: string) => void; onKeyDown: (event: KeyboardEvent) => void;
  width?: number; hints: readonly string[]; cycles: boolean;
}) {
  return (
    <div className="point-field" style={{ width }}>
      {!text && <Hint lines={hints} cycles={cycles} />}
      <textarea ref={field} rows={1} value={text} aria-label={message} maxLength={32_000} spellCheck={false} onChange={(event) => onText(event.target.value)} onKeyDown={onKeyDown} />
    </div>
  );
}

function keepsFocus(event: MouseEvent<HTMLElement>) {
  const target = event.target as Element;
  if (target.closest("button") || !target.closest("textarea, input, .point-list")) event.preventDefault();
}

function useHeight() {
  const [height, setHeight] = useState(0);
  const content = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const read = () => setHeight(node.offsetHeight);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  return { height, content };
}

function useHighest(value: number): number {
  const highest = useRef(value);
  highest.current = Math.max(highest.current, value);
  return highest.current;
}

function useMomentAfter(key: number, ms: number): boolean {
  const [isNow, setIsNow] = useState(false);
  useEffect(() => {
    if (!key) return;
    setIsNow(true);
    const timer = setTimeout(() => setIsNow(false), ms);
    return () => clearTimeout(timer);
  }, [key, ms]);
  return isNow;
}

function useKeys(keys: { onTab: (step: number) => void; held: PointBarBridge["held"]; isSpaceFree: boolean }) {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const down = (event: globalThis.KeyboardEvent) => {
      const { onTab, held, isSpaceFree } = latest.current;
      if (event.isComposing) return;
      if (event.key === "Control") held({ adds: true, away: false });
      else if (event.key === "Tab") {
        event.preventDefault();
        onTab(event.shiftKey ? -1 : 1);
      } else if (event.key === " " && isSpaceFree && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        if (!event.repeat) held({ adds: false, away: true });
      }
    };
    const letGo = () => latest.current.held({ adds: false, away: false });
    const up = (event: globalThis.KeyboardEvent) => { if (event.key === "Control" || event.key === " ") letGo(); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", letGo);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", letGo);
    };
  }, []);
}
