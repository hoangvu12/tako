import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { AnimatePresence, Reorder, motion, useDragControls, useReducedMotion, useTransform } from "motion/react";
import { Plus } from "../icons";
import { createEdgeIntent } from "./edge-intent";
import { dockOrder, isBusy } from "./mood";
import { HISTORY, MiniChat, type ChatScroll } from "./MiniChat";
import { useRowMoments } from "./rows";
import { LOOK_MS, attention, dotOf, eventKey, isFresh, isSeenEvent, newsOf, useSeen, type News } from "./seen";
import { say, type AmbientLabels } from "./say";
import { SPRING } from "@/lib/motion-presets";
import { BotMark, EASE_OUT, FADE, FADE_OUT, LIVELY, SETTLE, useAllClear, useSettledSignal, useTraceTransitions, useAmbientFeed, useNow, usePointerRegion, useSurfaceValue } from "./shared";
import type { AmbientAct, AmbientBot, AmbientBridge, AmbientMessage, DockLayout } from "./types";

export { dotOf, newsOf };

const EDGE = 14;
export const CARD_LEAVE_MS = 300;
export const HIDE_MS = 730;
const GRACE = 16;
export const DWELL_MS = 450;
const NUDGE_PX = 6;
const PEEK_MS = 3600;
const RADIUS = 22;
export const CARD_W = 304;
export const CHAT_SHARE = 0.6;
export const CHAT_MAX_H = 500;
const CHAT_MIN_H = 360;
export const SWAP_MS = 120;
const KEPT_MESSAGES = 120;

const CARD_GAP = 10;
const CARD_MARGIN = 8;
const CARD_OUT = { duration: 0.14, ease: EASE_OUT } as const;
const JUMP = { duration: 0 } as const;
const COLUMN_AWAY = { duration: 0.25, ease: EASE_OUT, delay: 0.06 } as const;
const GROW_W = { type: "spring", stiffness: 380, damping: 26, mass: 1 } as const;
const GROW_H = SPRING.height;
const SMALL = { scaleX: 0.6, scaleY: 0.5 } as const;
const NONE: readonly never[] = [];
const FALLBACK_DOCK: DockLayout["dock"] = { cell: 56, tile: 36, column: 64, open: 404, pad: 8, ear: 18, sliver: 6, margin: 28, overhang: 4 };

export function Dock({ bridge }: { bridge: AmbientBridge }) {
  const { snapshot, layout } = useAmbientFeed(bridge);
  const dock = layout?.surface === "dock" ? layout : null;
  const reduced = useReducedMotion() === true;
  const labelsKey = JSON.stringify(snapshot?.labels ?? {});
  const labels = useMemo(() => JSON.parse(labelsKey) as AmbientLabels, [labelsKey]);
  const bots: readonly AmbientBot[] = useMemo(() => snapshot?.bots ?? NONE, [snapshot]);
  const lang = snapshot?.lang ?? "";
  const d = dock?.dock ?? FALLBACK_DOCK;
  // the window runs past the screen's edge (ambient-geometry.mjs): the body paints into that strip, so no seam can show
  const over = d.overhang ?? 0;
  const stageW = dock?.width ?? d.open + over;
  const edge = stageW - over;
  const columnLeft = edge - d.column;
  const cardLeft = columnLeft - CARD_GAP - CARD_W;
  const stageH = dock?.height ?? 720;
  const maxBody = dock?.body ?? stageH - 2 * (d.ear + d.margin);

  const [ids, setIds] = useState<string[]>([]);
  const idsNow = useRef(ids);
  idsNow.current = ids;
  const dragging = useRef(false);
  const moved = useRef(false);
  useEffect(() => {
    if (dragging.current) return;
    const next = dockOrder(bots, dock?.order ?? NONE).map((bot) => bot.id);
    setIds((was) => (was.length === next.length && was.every((id, index) => id === next[index]) ? was : next));
  }, [bots, dock?.order]);
  const byId = new Map(bots.map((bot) => [bot.id, bot]));
  const shown = ids.map((id) => byId.get(id)).filter((bot): bot is AmbientBot => Boolean(bot));

  const [out, setOut] = useState(false);
  const [peek, setPeek] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [card, setCard] = useState<string | null>(null);
  const [lastCard, setLastCard] = useState<string | null>(null);
  useEffect(() => { if (card) setLastCard(card); }, [card]);
  const slidOut = out || peek || pinned || card !== null;

  const { seen, mark } = useSeen(bridge, bots, false);
  useSettledSignal(bridge, slidOut);
  const traced = useRef({ slidOut: false, card: null as string | null });
  useEffect(() => {
    if (traced.current.slidOut !== slidOut) bridge.trace?.(slidOut ? "state-column-out" : "state-column-closing", `out=${out} peek=${peek} pinned=${pinned}`);
    if (traced.current.card !== card) bridge.trace?.(card ? "state-card" : "state-card-closing", card ? "a bot" : "");
    traced.current = { slidOut, card };
  }, [slidOut, card, out, peek, pinned, bridge]);
  const { cheer } = useAllClear(attention(bots, seen).some((bot) => bot.status !== "idle"), 2400);

  const calling = bots.filter((bot) => !bot.quiet && (bot.status === "needs-you" || (bot.status === "error" && isFresh(bot, seen)))).map((bot) => bot.id).join(",");
  const lastCalling = useRef<string | null>(null);
  const peekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!snapshot) return;
    const first = lastCalling.current === null;
    const before = new Set((lastCalling.current ?? "").split(",").filter(Boolean));
    lastCalling.current = calling;
    if (first || !calling.split(",").some((id) => id && !before.has(id))) return;
    setPeek(true);
    clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(false), PEEK_MS);
  }, [calling, snapshot]);
  useEffect(() => () => clearTimeout(peekTimer.current), []);

  const content = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [contentH, setContentH] = useState(d.cell + 2 * d.pad);
  useLayoutEffect(() => {
    const node = content.current;
    if (!node) return;
    const measure = () => setContentH(node.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const bodyH = Math.min(contentH, maxBody);
  const traceAs = (what: string) => (bridge.trace ? (event: string, detail?: string) => bridge.trace!(`${what}:${event}`, detail) : undefined);
  const h = useSurfaceValue(bodyH, reduced, undefined, undefined, traceAs("height"));
  const slide = useSurfaceValue(slidOut ? 0 : d.column - d.sliver, reduced, slidOut, COLUMN_AWAY, traceAs("column"), SPRING.soft);
  useTraceTransitions(bridge);
  const top = useTransform(h, (value) => Math.round((stageH - value) / 2));
  const clip = useTransform(() => {
    const t = top.get();
    return `inset(${t}px 0px ${Math.max(0, stageH - t - h.get())}px ${Math.max(0, columnLeft)}px round ${RADIUS}px 0px 0px ${RADIUS}px)`;
  });
  const earTop = useTransform(top, (value) => value - d.ear);
  const earBottom = useTransform(() => top.get() + h.get());

  const cardInner = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(64);
  useLayoutEffect(() => {
    const node = cardInner.current;
    if (!node) return;
    const measure = () => setCardH(node.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const [anchor, setAnchor] = useState(stageH / 2);
  const shownId = card ?? lastCard;
  useLayoutEffect(() => {
    const row = shownId ? list.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(shownId)}"]`) : null;
    if (!row || !list.current) return;
    setAnchor(top.get() + list.current.offsetTop + row.offsetTop - list.current.scrollTop + row.offsetHeight / 2);
  }, [shownId, contentH, ids, bodyH, top]);
  const cardY = Math.round(Math.min(stageH - cardH - CARD_MARGIN, Math.max(CARD_MARGIN, anchor - cardH / 2)));
  const cardShown = card !== null;
  const leavingAt = useRef({ y: cardY, h: cardH });
  if (cardShown) leavingAt.current = { y: cardY, h: cardH };
  const wasShown = useRef(false);
  const glide = wasShown.current && !reduced ? SPRING.settle : JUMP;
  useEffect(() => { wasShown.current = cardShown; });

  const live = useRef({ slidOut, cardShown, cardY, cardH });
  live.current = { slidOut, cardShown, cardY, cardH };
  const overCard = useCallback((x: number, y: number) => {
    const { cardShown: showing, cardY: cy, cardH: ch } = live.current;
    return showing && x >= cardLeft - GRACE && x <= columnLeft + 2 && y >= cy - GRACE && y <= cy + ch + GRACE;
  }, [cardLeft, columnLeft]);
  const anyBots = useRef(false);
  anyBots.current = bots.length > 0;
  const hit = useCallback((x: number, y: number) => {
    if (!anyBots.current) return false;
    if (overCard(x, y)) return true;
    const t = top.get();
    if (!live.current.slidOut) return y >= t - d.ear && y <= t + h.get() + d.ear && x >= edge - EDGE;
    return y >= t - d.ear - GRACE && y <= t + h.get() + d.ear + GRACE && x >= columnLeft - GRACE;
  }, [overCard, top, h, d.ear, edge, columnLeft]);
  const solid = useCallback((x: number, y: number) => {
    if (!anyBots.current) return false;
    const { slidOut: outNow, cardShown: showing, cardY: cy, cardH: ch } = live.current;
    if (showing && x >= cardLeft && x <= cardLeft + CARD_W && y >= cy && y <= cy + ch) return true;
    const t = top.get();
    return y >= t - d.ear && y <= t + h.get() + d.ear && x >= (outNow ? columnLeft : edge - d.sliver);
  }, [cardLeft, top, h, d.ear, d.sliver, edge, columnLeft]);

  const chosen = useRef(false);
  const landing = useRef<{ x: number; y: number; id: string } | null>(null);
  const under = useRef<string | null>(null);
  const dwell = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cardLeave = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pinnedNow = useRef(pinned);
  pinnedNow.current = pinned;
  const show = useCallback((id: string) => {
    clearTimeout(dwell.current);
    clearTimeout(cardLeave.current);
    chosen.current = true;
    setCard(id);
  }, []);
  const letGo = useCallback(() => {
    clearTimeout(dwell.current);
    clearTimeout(cardLeave.current);
    cardLeave.current = setTimeout(() => { if (!pinnedNow.current) setCard(null); }, CARD_LEAVE_MS);
  }, []);
  const consider = useCallback((x: number, y: number) => {
    if (overCard(x, y)) { clearTimeout(cardLeave.current); return; }
    const id = under.current;
    if (!id) { if (live.current.cardShown) letGo(); else clearTimeout(dwell.current); return; }
    clearTimeout(cardLeave.current);
    if (chosen.current || live.current.cardShown) { show(id); return; }
    const land = landing.current;
    if (land && land.id !== id) { show(id); return; }
    if (!land) {
      landing.current = { x, y, id };
      clearTimeout(dwell.current);
      dwell.current = setTimeout(() => { if (under.current) show(under.current); }, DWELL_MS);
      return;
    }
    if (Math.hypot(x - land.x, y - land.y) > NUDGE_PX) show(id);
  }, [overCard, letGo, show]);
  const intent = useMemo(() => createEdgeIntent(() => { clearTimeout(hideTimer.current); setOut(true); }), []);
  const inside = usePointerRegion(bridge, hit, () => {
    if (!live.current.slidOut) return;
    clearTimeout(hideTimer.current);
    setOut(true);
  }, () => {
    clearTimeout(hideTimer.current);
    intent.reset();
    under.current = null;
    letGo();
    hideTimer.current = setTimeout(() => {
      if (dragging.current) return;
      setOut(false);
      chosen.current = false;
      landing.current = null;
    }, HIDE_MS);
  }, undefined, solid);
  const lastPoint = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const move = (event: MouseEvent) => {
      lastPoint.current = { x: event.clientX, y: event.clientY };
      const edgeOnly = !live.current.slidOut;
      intent.point({ x: event.clientX, y: event.clientY, inZone: inside.current && edgeOnly, buttons: event.buttons });
      if (inside.current && !edgeOnly) consider(event.clientX, event.clientY);
    };
    let swallow = false;
    const press = (event: PointerEvent) => {
      swallow = false;
      if (!inside.current || live.current.slidOut) return;
      intent.press();
      swallow = true;
      event.preventDefault();
      event.stopPropagation();
    };
    const click = (event: MouseEvent) => { if (swallow) { swallow = false; event.preventDefault(); event.stopPropagation(); } };
    document.addEventListener("mousemove", move, { passive: true });
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("click", click, true);
    };
  }, [inside, consider, intent]);
  useEffect(() => () => { intent.dispose(); clearTimeout(hideTimer.current); clearTimeout(dwell.current); clearTimeout(cardLeave.current); }, [intent]);
  const pointAt = (id: string | null) => {
    under.current = id;
    if (id && (chosen.current || live.current.cardShown)) show(id);
    else if (!id && live.current.cardShown && !overCard(lastPoint.current.x, lastPoint.current.y)) letGo();
  };
  // a mascot taking focus shows its card only when the keyboard moved it there: macOS hands this panel the key when
  // another (the island) gives it up, and the page then puts focus back where it last was, which must not open anything
  const keyboard = useRef(false);
  useEffect(() => {
    const key = (event: { key: string }) => { if (event.key === "Tab" || event.key.startsWith("Arrow")) keyboard.current = true; };
    const point = () => { keyboard.current = false; };
    // focus moving to this panel from elsewhere is a window switch, not a reach for the dock; while the pointer already
    // rests on the edge it is that very reach (a click there, or macOS keying the panel), which must not cancel the rest
    const focus = () => { if (!inside.current) intent.quiet(); bridge.trace?.("window-focus", `inside=${inside.current}`); };
    document.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", point, true);
    window.addEventListener("focus", focus);
    return () => { document.removeEventListener("keydown", key, true); document.removeEventListener("pointerdown", point, true); window.removeEventListener("focus", focus); };
  }, [bridge, inside, intent]);
  useEffect(() => {
    const blur = () => {
      intent.quiet();
      keyboard.current = false;
      setPinned(false);
      bridge.typing?.(false);
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (!inside.current) { setCard(null); setOut(false); chosen.current = false; landing.current = null; }
    };
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  }, [inside, bridge, intent]);

  const since = useRef<{ id: string; at: number } | null>(null);
  useEffect(() => {
    const was = since.current;
    since.current = card ? { id: card, at: Date.now() } : null;
    if (!was || was.id === card || Date.now() - was.at < LOOK_MS) return;
    const bot = byId.get(was.id);
    if (bot && isFresh(bot, seen)) mark([eventKey(bot)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card]);

  const now = useNow(slidOut);
  const { sent, cheering, markSent } = useRowMoments(bots);
  const save = (next: string[]) => bridge.order(next);
  const nudge = (id: string, step: -1 | 1) => {
    const index = ids.indexOf(id), to = index + step;
    if (index < 0 || to < 0 || to >= ids.length) return;
    const next = [...ids];
    [next[index], next[to]] = [next[to]!, next[index]!];
    setIds(next);
    save(next);
  };
  const act = (bot: AmbientBot, next: AmbientAct) => {
    if (next.kind === "answer" || next.kind === "allow" || next.kind === "deny") markSent(bot);
    bridge.act(next);
  };
  const open = (bot: AmbientBot) => {
    if (moved.current) { moved.current = false; return; }
    if (isFresh(bot, seen)) mark([eventKey(bot)]);
    bridge.open(bot.id, bot.threadId);
  };
  const pin = useCallback((on: boolean) => { setPinned(on); bridge.typing?.(on); }, [bridge]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    pin(false); setCard(null); setOut(false);
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const listMax = Math.max(d.cell, maxBody - 2 * d.pad - d.cell);
  const shownBot = shownId ? byId.get(shownId) ?? null : null;
  const kept = useRef(new Map<string, { chat: AmbientMessage[]; hasMore: boolean }>());
  const scrolls = useRef(new Map<string, ChatScroll>());
  const cardBot = useMemo(() => {
    if (!shownBot) return null;
    const was = kept.current.get(shownBot.id);
    const chat = keepHistory(was?.chat, shownBot.chat ?? NONE);
    const hasMore = shownBot.hasMore ?? (chat.length > (shownBot.chat?.length ?? 0) ? was?.hasMore ?? false : false);
    kept.current.set(shownBot.id, { chat, hasMore });
    return chat === shownBot.chat && hasMore === Boolean(shownBot.hasMore) ? shownBot : { ...shownBot, chat, hasMore };
  }, [shownBot]);
  const [history, setHistory] = useState<{ id: string | null; limit: number }>({ id: null, limit: HISTORY });
  useEffect(() => {
    const id = card;
    setHistory((was) => (was.id === id ? was : { id, limit: HISTORY }));
  }, [card]);
  useEffect(() => {
    bridge.viewing?.(history.id ? { botId: history.id, limit: history.limit } : null);
  }, [bridge, history]);
  const chatMax = Math.round(Math.min(stageH - 2 * CARD_MARGIN, CHAT_MAX_H, Math.max(CHAT_MIN_H, stageH * CHAT_SHARE)));
  const page = useRef<HTMLDivElement>(null);
  const pageOf = useRef<string | null>(null);
  const shownIds = useRef<string[]>([]);
  shownIds.current = shown.map((bot) => bot.id);
  useLayoutEffect(() => {
    const was = pageOf.current;
    pageOf.current = cardShown ? cardBot?.id ?? null : null;
    if (!cardShown || !cardBot || was === cardBot.id) return;
    const easing = `cubic-bezier(${EASE_OUT.join(", ")})`;
    if (!was || !wasShown.current) {
      page.current?.animate?.(
        reduced ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "translateY(8px)", filter: "blur(4px)" }, { opacity: 1, transform: "none", filter: "blur(0px)" }],
        { duration: 200, delay: reduced ? 0 : 90, easing, fill: "backwards" },
      );
      return;
    }
    const dir = shownIds.current.indexOf(cardBot.id) >= shownIds.current.indexOf(was) ? 1 : -1;
    page.current?.animate?.(
      reduced ? [{ opacity: 0.5 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateY(${dir * 8}px)`, filter: "blur(4px)" }, { opacity: 1, transform: "none", filter: "blur(0px)" }],
      { duration: reduced ? SWAP_MS : 200, easing },
    );
  }, [cardBot?.id, cardShown, reduced]);
  const handlers = useRef<MascotHandlers>(null!);
  handlers.current = {
    open: (id) => { const bot = byId.get(id); if (bot) open(bot); },
    point: (id) => pointAt(id),
    focus: (id) => { if (keyboard.current) show(id); },
    dragStart: () => { dragging.current = true; moved.current = true; setCard(null); },
    dragEnd: () => { dragging.current = false; save(idsNow.current); },
    press: () => { moved.current = false; },
    move: (id, step) => nudge(id, step),
  };

  return (
    <div className="amb-stage" data-empty={bots.length ? undefined : ""} style={{ width: stageW, height: stageH }} onKeyDown={onKeyDown}>
      <motion.div
        className="amb-dock"
        role="region"
        aria-label={say(labels, "dock")}
        data-hidden={slidOut ? undefined : ""}
        style={{ x: slide, width: stageW, height: stageH, ["--amb-over" as string]: `${over}px` }}
      >
        <motion.span aria-hidden className="amb-ear amb-ear-top" style={{ y: earTop, width: d.ear, height: d.ear }} />
        <motion.span aria-hidden className="amb-ear amb-ear-bottom" style={{ y: earBottom, width: d.ear, height: d.ear }} />
        <motion.div className="amb-dock-body" style={{ clipPath: clip }}>
          <motion.div ref={content} className="amb-dock-column" style={{ y: top, left: columnLeft, width: d.column + over, paddingBlock: d.pad }}>
            <Reorder.Group ref={list} as="ul" axis="y" values={ids} onReorder={setIds} className="amb-dock-list" style={{ maxHeight: listMax }} onPointerLeave={() => pointAt(null)}>
              {shown.map((bot, index) => (
                <DockMascot
                  key={bot.id}
                  index={index}
                  cheer={cheer}
                  bot={bot}
                  labels={labels}
                  tile={d.tile}
                  cell={d.cell}
                  live={slidOut}
                  reduced={reduced}
                  showing={card === bot.id}
                  news={newsOf(bot, seen)}
                  state={cheering.has(bot.id) ? "celebrate" : sent.has(bot.id) ? "approving" : isSeenEvent(bot, seen) ? "idle" : undefined}
                  handlers={handlers}
                />
              ))}
            </Reorder.Group>
            <div className="amb-dock-foot" style={{ height: d.cell, width: d.column }}>
              <button type="button" className="amb-dock-plus" aria-label={say(labels, "newBot")} title={say(labels, "newBot")} onClick={() => bridge.act({ kind: "new-bot" })}>
                <Plus size={18} strokeWidth={1.5} aria-hidden />
              </button>
            </div>
          </motion.div>
        </motion.div>
      </motion.div>
      <motion.div
        className="amb-card"
        role="dialog"
        aria-label={cardBot?.name}
        data-card={card ?? undefined}
        inert={!cardShown}
        style={{ left: cardLeft, top: 0, width: CARD_W, transformOrigin: "100% 50%" }}
        initial={reduced ? false : { opacity: 0, ...SMALL }}
        animate={cardShown
          ? { opacity: 1, scaleX: 1, scaleY: 1, x: 0, y: cardY, height: cardH }
          : { opacity: 0, scaleX: reduced ? 1 : 0.97, scaleY: reduced ? 1 : 0.97, x: reduced ? 0 : 6, y: leavingAt.current.y, height: leavingAt.current.h, transitionEnd: reduced ? undefined : SMALL }}
        transition={cardShown
          ? { opacity: { duration: 0.12, ease: EASE_OUT }, scaleX: glide === JUMP && !reduced ? GROW_W : SETTLE, scaleY: glide === JUMP && !reduced ? GROW_H : SETTLE, x: SETTLE, y: glide, height: glide === JUMP ? JUMP : GROW_H }
          : { opacity: CARD_OUT, scaleX: CARD_OUT, scaleY: CARD_OUT, x: CARD_OUT, y: JUMP, height: JUMP }}
      >
        <div ref={cardInner} className="amb-card-inner">
          {cardBot && (
            <div ref={page} className="amb-card-page" data-page={cardBot.id}>
              <MiniChat
                bot={cardBot}
                labels={labels}
                lang={lang}
                now={now}
                sent={sent.has(cardBot.id)}
                fresh={isFresh(cardBot, seen) && !cardBot.quiet}
                onOpen={() => open(cardBot)}
                onAct={(next) => act(cardBot, next)}
                onPin={pin}
                onDismiss={() => mark([eventKey(cardBot)])}
                maxHeight={chatMax}
                scrolls={scrolls.current}
                onMore={() => setHistory((was) => (was.id === cardBot.id ? { id: was.id, limit: Math.max(was.limit, cardBot.chat?.length ?? 0) + HISTORY } : was))}
              />
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

interface MascotHandlers {
  open: (id: string) => void;
  point: (id: string) => void;
  focus: (id: string) => void;
  dragStart: () => void;
  dragEnd: () => void;
  press: () => void;
  move: (id: string, step: -1 | 1) => void;
}

interface MascotProps {
  index: number; cheer: number; bot: AmbientBot; labels: AmbientLabels; tile: number; cell: number; live: boolean; reduced: boolean; showing: boolean;
  news: News; state: "celebrate" | "approving" | "idle" | undefined; handlers: RefObject<MascotHandlers>;
}

const sameMascot = (a: AmbientBot, b: AmbientBot) => a.id === b.id && a.name === b.name && a.color === b.color && a.look === b.look && a.face === b.face
  && a.avatar === b.avatar && a.status === b.status && a.step === b.step && a.asks === b.asks && a.quiet === b.quiet;

const DockMascot = memo(function DockMascot({ index, cheer, bot, labels, tile, cell, live, reduced, showing, news, state, handlers }: MascotProps) {
  const controls = useDragControls();
  const on = () => handlers.current;
  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    on().move(bot.id, event.key === "ArrowUp" ? -1 : 1);
  };
  const onPointerDown = (event: ReactPointerEvent) => { on().press(); controls.start(event); };
  const tick = bot.quiet ? null : news ?? (isBusy(bot.status) ? "busy" : null);
  const dot = dotOf(bot, news);
  const bubble = news === "ask" || news === "error" ? news : null;
  return (
    <Reorder.Item
      as="li"
      value={bot.id}
      className="amb-dock-cell"
      data-row={bot.id}
      style={{ height: cell }}
      onPointerEnter={() => on().point(bot.id)}
      dragListener={false}
      dragControls={controls}
      onDragStart={() => on().dragStart()}
      onDragEnd={() => on().dragEnd()}
      whileDrag={reduced ? undefined : { scale: 1.06 }}
      transition={SETTLE}
    >
      <button
        type="button"
        className="amb-dock-bot"
        data-showing={showing || undefined}
        aria-label={`${say(labels, "open", { name: bot.name })}. ${bot.status === "idle" ? "" : `${say(labels, bot.status)}. `}${say(labels, "reorder")}`}
        aria-expanded={showing}
        onPointerDown={onPointerDown}
        onClick={() => on().open(bot.id)}
        onFocus={() => on().focus(bot.id)}
        onKeyDown={onKeyDown}
      >
        <span className="amb-lift">
          <motion.span className="amb-dock-mark" whileTap={reduced ? undefined : { scale: 0.96 }}
            initial={false} animate={{ x: live || reduced ? 0 : 12 }}
            transition={live && !reduced ? { ...SPRING.fade, delay: 0.06 + Math.min(index, 8) * 0.045 } : { duration: 0.1 }}>
            <BotMark bot={bot} size={tile} state={state} animated={live} awake={live} index={index} cheer={cheer} />
          </motion.span>
        </span>
        <AnimatePresence initial={false}>
          {bubble && (
            <motion.span
              key={bubble}
              className="amb-bubble"
              data-kind={bubble}
              aria-hidden
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.5 }}
              animate={{ opacity: 1, scale: 1, transition: { opacity: FADE, scale: LIVELY } }}
              exit={{ opacity: 0, scale: reduced ? 1 : 0.6, transition: FADE_OUT }}
            >
              {bubble === "ask" ? Math.max(1, bot.asks) : "!"}
            </motion.span>
          )}
        </AnimatePresence>
        {dot && <span className="amb-state-dot" data-state={dot} aria-hidden />}
        {tick && <span className="amb-tick" data-kind={tick} aria-hidden />}
      </button>
    </Reorder.Item>
  );
}, (a, b) => sameMascot(a.bot, b.bot) && a.index === b.index && a.cheer === b.cheer && a.labels === b.labels && a.tile === b.tile && a.cell === b.cell
  && a.live === b.live && a.reduced === b.reduced && a.showing === b.showing && a.news === b.news && a.state === b.state && a.handlers === b.handlers);

/** A bot's chat as far back as it has been seen: the summary's newest messages after the older ones kept from before
 * (each message's longer copy wins: a summary for a bot not on show carries only a line of each). */
export function keepHistory(kept: readonly AmbientMessage[] | undefined, chat: readonly AmbientMessage[]): AmbientMessage[] {
  if (!kept?.length || !chat.length) return chat as AmbientMessage[];
  const start = kept.findIndex((message) => message.id === chat[0]!.id);
  if (start < 0) return chat as AmbientMessage[];
  const longer = new Map(kept.slice(start).map((message) => [message.id, message.text]));
  let changed = start > 0;
  const newest = chat.map((message) => {
    const text = longer.get(message.id);
    if (text === undefined || text.length <= message.text.length) return message;
    changed = true;
    return { ...message, text };
  });
  return changed ? [...kept.slice(0, start), ...newest].slice(-KEPT_MESSAGES) : chat as AmbientMessage[];
}
