import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Reorder, motion, useReducedMotion, useTransform } from "motion/react";
import { BareButton } from "@/components/atoms/BareButton";
import { Plus } from "@/icons";
import { EASE_OUT, SPRING } from "@/lib/motion-presets";
import { useAnswers } from "../asks";
import { say, type AmbientLabels } from "../say";
import { LOOK_MS, attention, isFresh, newsOf, useSeen } from "../seen";
import { traceAs, useAllClear, useAmbientFeed, useHeight, useNow, useSettledSignal, useSurfaceValue, useTraceTransitions } from "../shared";
import type { AmbientBot, AmbientBridge, DockLayout } from "../types";
import { CARD_W, chatHeight, useCardPlace } from "./card-place";
import { DockCard } from "./DockCard";
import { DockMascot, type MascotHandlers } from "./DockMascot";
import { MiniChat, type ChatScroll } from "./MiniChat";
import { useChatHistory } from "./use-chat-history";
import { useDockOrder } from "./use-dock-order";
import { useDockVisit, usePeek, type DockArea } from "./use-dock-visit";

const EDGE = 14;
const GRACE = 16;
const RADIUS = 22;
const CARD_GAP = 10;
const COLUMN_AWAY = { duration: 0.25, ease: EASE_OUT, delay: 0.06 } as const;
const NO_BOTS: readonly AmbientBot[] = [];
const BEFORE_LAYOUT: DockLayout["dock"] = { cell: 56, tile: 36, column: 64, open: 404, pad: 8, ear: 18, sliver: 6, margin: 28, overhang: 4 };
const NOWHERE: DockArea = { isOnCard: () => false, isNear: () => false, isDrawn: () => false };

export function Dock({ bridge }: { bridge: AmbientBridge }) {
  const { snapshot, layout } = useAmbientFeed(bridge);
  const dock = layout?.surface === "dock" ? layout : null;
  const reduced = useReducedMotion() === true;
  const labels = useSameLabels(snapshot?.labels);
  const bots = snapshot?.bots ?? NO_BOTS;
  const d = dock?.dock ?? BEFORE_LAYOUT;
  const over = d.overhang ?? 0;
  const stageW = dock?.width ?? d.open + over, stageH = dock?.height ?? 720;
  const edge = stageW - over, columnLeft = edge - d.column, cardLeft = columnLeft - CARD_GAP - CARD_W;
  const maxBody = dock?.body ?? stageH - 2 * (d.ear + d.margin);

  const { seen, see } = useSeen(bridge, bots, false);
  const { cheer } = useAllClear(attention(bots, seen).some(({ status }) => status !== "idle"));
  const order = useDockOrder(bots, (ids) => bridge.order(ids), dock?.order);
  const byId = new Map(bots.map((bot) => [bot.id, bot]));
  const shown = order.ids.flatMap((id) => byId.get(id) ?? []);
  const area = useRef(NOWHERE);
  const { card, slidOut, pin, pointAt, focusOn, putCardAway, putAway } = useDockVisit(bridge, { area, isDragging: order.isDragging, isPeeking: usePeek(snapshot && bots, seen) });
  useSettledSignal(bridge, slidOut);
  useTraceTransitions(bridge);
  useSeenByLooking(card, (id) => { const bot = byId.get(id); if (bot) see(bot); });

  const column = useHeight(d.cell + 2 * d.pad);
  const bodyH = Math.min(column.height, maxBody);
  const height = useSurfaceValue(bodyH, reduced, { trace: traceAs(bridge, "height") });
  const slide = useSurfaceValue(slidOut ? 0 : d.column - d.sliver, reduced, { isOutward: slidOut, toward: SPRING.soft, away: COLUMN_AWAY, trace: traceAs(bridge, "column") });
  const top = useTransform(height, (value) => Math.round((stageH - value) / 2));
  const clipPath = useTransform(() => `inset(${top.get()}px 0px ${Math.max(0, stageH - top.get() - height.get())}px ${Math.max(0, columnLeft)}px round ${RADIUS}px 0px 0px ${RADIUS}px)`);
  const earTop = useTransform(top, (value) => value - d.ear);
  const earBottom = useTransform(() => top.get() + height.get());

  const shownId = useLastShown(card);
  const list = useRef<HTMLUListElement>(null);
  const { words, ...place } = useCardPlace({ shownId, list, listMovesWith: `${order.ids.join()} ${column.height} ${bodyH}`, top, stageH });
  const isOnCard = (x: number, y: number, slack: number, right: number) => card !== null && x >= cardLeft - slack && x <= right && y >= place.y - slack && y <= place.y + place.height + slack;
  const isBesideColumn = (y: number, slack: number) => y >= top.get() - d.ear - slack && y <= top.get() + height.get() + d.ear + slack;
  const isOnCardOrTheGap = (x: number, y: number) => isOnCard(x, y, GRACE, columnLeft + 2);
  area.current = bots.length ? {
    isOnCard: isOnCardOrTheGap,
    isNear: (x, y) => isOnCardOrTheGap(x, y) || (slidOut ? isBesideColumn(y, GRACE) && x >= columnLeft - GRACE : isBesideColumn(y, 0) && x >= edge - EDGE),
    isDrawn: (x, y) => isOnCard(x, y, 0, cardLeft + CARD_W) || (isBesideColumn(y, 0) && x >= (slidOut ? columnLeft : edge - d.sliver)),
  } : NOWHERE;

  const now = useNow(slidOut);
  const { sent, poseOf, act } = useAnswers(bots, (next) => bridge.act(next));
  const open = (bot: AmbientBot) => {
    see(bot);
    bridge.open(bot.id, bot.threadId);
  };
  const { bot: cardBot, showMore } = useChatHistory(bridge, (shownId && byId.get(shownId)) || null, card);
  const scrolls = useRef(new Map<string, ChatScroll>());
  const handlers = useRef<MascotHandlers>(null!);
  handlers.current = {
    open: (id) => { const bot = byId.get(id); if (bot && !order.takeClickAfterDrag()) open(bot); },
    point: pointAt,
    focus: focusOn,
    dragStart: () => { order.dragStart(); putCardAway(); },
    dragEnd: order.dragEnd,
    press: order.press,
    move: order.nudge,
  };
  const newBot = say(labels, "newBot");

  return (
    <div className="amb-stage" data-empty={bots.length ? undefined : ""} style={{ width: stageW, height: stageH }} onKeyDown={(event: KeyboardEvent) => { if (event.key === "Escape") putAway(); }}>
      <motion.div
        className="amb-dock"
        role="region"
        aria-label={say(labels, "dock")}
        data-hidden={slidOut ? undefined : ""}
        style={{ x: slide, width: stageW, height: stageH, ["--amb-over" as string]: `${over}px` }}
      >
        <motion.span aria-hidden className="amb-ear amb-ear-top" style={{ y: earTop, width: d.ear, height: d.ear }} />
        <motion.span aria-hidden className="amb-ear amb-ear-bottom" style={{ y: earBottom, width: d.ear, height: d.ear }} />
        <motion.div className="amb-dock-body" style={{ clipPath }}>
          <motion.div ref={column.ref} className="amb-dock-column" style={{ y: top, left: columnLeft, width: d.column + over, paddingBlock: d.pad }}>
            <Reorder.Group
              ref={list}
              as="ul"
              axis="y"
              values={order.ids}
              onReorder={order.setIds}
              className="amb-dock-list"
              style={{ maxHeight: Math.max(d.cell, maxBody - 2 * d.pad - d.cell) }}
              onPointerLeave={() => pointAt(null)}
            >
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
                  state={poseOf(bot, seen)}
                  handlers={handlers}
                />
              ))}
            </Reorder.Group>
            <div className="amb-dock-foot" style={{ height: d.cell, width: d.column }}>
              <BareButton className="amb-dock-plus" aria-label={newBot} title={newBot} onClick={() => bridge.act({ kind: "new-bot" })}>
                <Plus size={18} strokeWidth={1.5} aria-hidden />
              </BareButton>
            </div>
          </motion.div>
        </motion.div>
      </motion.div>
      <DockCard bot={cardBot} card={card} order={order.ids} left={cardLeft} {...place} words={words} reduced={reduced}>
        {cardBot && (
          <MiniChat
            bot={cardBot}
            labels={labels}
            lang={snapshot?.lang ?? ""}
            now={now}
            sent={sent.has(cardBot.id)}
            fresh={isFresh(cardBot, seen) && !cardBot.quiet}
            maxHeight={chatHeight(stageH)}
            scrolls={scrolls.current}
            onAct={(next) => act(cardBot, next)}
            onOpen={() => open(cardBot)}
            onPin={pin}
            onDismiss={() => see(cardBot)}
            onMore={showMore}
          />
        )}
      </DockCard>
    </div>
  );
}

function useSameLabels(labels: AmbientLabels = {}): AmbientLabels {
  const words = JSON.stringify(labels);
  return useMemo(() => JSON.parse(words) as AmbientLabels, [words]);
}

function useLastShown(card: string | null): string | null {
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => { if (card) setLast(card); }, [card]);
  return card ?? last;
}

function useSeenByLooking(card: string | null, see: (id: string) => void) {
  const looking = useRef<{ id: string; since: number } | null>(null);
  const seeNow = useRef(see);
  seeNow.current = see;
  useEffect(() => {
    const was = looking.current;
    looking.current = card ? { id: card, since: Date.now() } : null;
    if (was && was.id !== card && Date.now() - was.since >= LOOK_MS) seeNow.current(was.id);
  }, [card]);
}
