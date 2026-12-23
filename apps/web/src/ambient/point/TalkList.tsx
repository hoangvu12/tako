import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CircleAlert } from "../../icons";
import { PENDING_MS } from "../MiniChat";
import { isBusy } from "../mood";
import { Reveal, rowLine, trayFor } from "../rows";
import { say, type AmbientLabels } from "../say";
import type { AmbientAct, AmbientBot } from "../types";
import { Answer } from "./Answer";
import { LevelMark } from "./LevelMark";
import { flyFace, flyWords, type Seat } from "./motion";
import { talkRows, type Talk } from "./talk";

export interface TalkListProps {
  bot: AmbientBot;
  labels: AmbientLabels;
  talk: Talk;
  takeFlightStart: () => { words: Seat; face: Seat | null } | null;
  wasJustAnswered: boolean;
  onAct: (act: AmbientAct) => void;
  onOpen: () => void;
  onLink: (url: string) => void;
}

type Turn = "sent" | "running" | "over";

function useTurn(sentId: string | undefined, busy: boolean): Turn {
  const [seen, setSeen] = useState<{ sentId: string | undefined; turn: Turn }>({ sentId: undefined, turn: "over" });
  useEffect(() => {
    if (!sentId) return;
    setSeen({ sentId, turn: "sent" });
    const timer = setTimeout(() => setSeen((was) => (was.turn === "sent" ? { sentId, turn: "over" } : was)), PENDING_MS);
    return () => clearTimeout(timer);
  }, [sentId]);
  useEffect(() => setSeen((was) => (busy ? { ...was, turn: "running" } : was.turn === "running" ? { ...was, turn: "over" } : was)), [busy]);
  return seen.sentId === sentId ? seen.turn : "sent";
}

const HEADER = 76;

export function TalkList({ bot, labels, talk, takeFlightStart, wasJustAnswered, onAct, onOpen, onLink }: TalkListProps) {
  const reduced = useReducedMotion() === true;
  const list = useRef<HTMLDivElement>(null);
  const [field, setField] = useState<"reply" | "answer" | null>(null);
  const rows = talkRows(bot.chat ?? [], talk);
  const busy = isBusy(bot.status), last = rows.at(-1), sentId = talk.sent.at(-1)?.id;
  const turn = useTurn(sentId, busy);
  const isAsking = bot.status === "needs-you" && !wasJustAnswered;
  const isWorking = busy || (turn === "sent" && last?.from === "you" && last.isSent && !isAsking);
  const failure = turn === "over" && bot.status === "error" ? rowLine(bot, labels).text : "";
  const tray = isAsking ? trayFor(bot, labels, field, setField, onAct, onOpen, () => {}) : null;

  useLayoutEffect(() => {
    const node = list.current!;
    const newest = node.querySelector<HTMLElement>("[data-newest]");
    node.scrollTop = newest?.dataset.from === "bot" ? newest.offsetTop - HEADER : node.scrollHeight;
  }, [last?.id]);
  useLayoutEffect(() => {
    if (isWorking || isAsking || failure || last?.hasLostPicks) list.current!.scrollTop = list.current!.scrollHeight;
  }, [isWorking, isAsking, failure, last?.hasLostPicks]);
  useLayoutEffect(() => {
    const seats = takeFlightStart();
    if (!sentId || !seats || reduced) return;
    const row = list.current!.querySelector("[data-newest]"), face = list.current!.querySelector(".point-working-face");
    flyWords(seats.words, row!.querySelector<HTMLElement>(".point-bubble")!, row!.querySelector<HTMLElement>(".point-icons"), Boolean(seats.face));
    if (seats.face && face) flyFace(seats.face, face);
  }, [sentId, reduced, takeFlightStart]);

  return (
    <div ref={list} className="point-list" role="log" aria-label={bot.name} aria-busy={isWorking || undefined}>
      {rows.map((row) => (
        <Fragment key={row.id}>
          {row.isSent && (
            <div className="point-row" data-from={row.from} data-newest={row === last ? "" : undefined}>
              {row.icons.length > 0 && <span className="point-icons">{row.icons.map((icon, index) => <img key={index} src={`data:image/png;base64,${icon}`} alt="" />)}</span>}
              <div className="point-bubble" dir="auto">{row.from === "bot" ? <Answer text={row.text} onLink={onLink} /> : row.text}</div>
            </div>
          )}
          {row.hasLostPicks && <p className="point-lost">{say(labels, "pointLost")}</p>}
        </Fragment>
      ))}
      {failure && <p className="point-failure"><CircleAlert size={13} strokeWidth={2} aria-hidden />{failure}</p>}
      {isWorking && (
        <div className="point-working">
          <span className="point-working-face"><LevelMark bot={bot} state={busy ? undefined : "computing"} /></span>
          <Doing words={rowLine(busy ? bot : { ...bot, status: "thinking", detail: "" }, labels).text} />
        </div>
      )}
      <AnimatePresence initial={false}>
        {tray && (
          <Reveal key="ask" className="amb-tray-wrap">
            <div className="point-ask"><p dir="auto">{rowLine(bot, labels).text}</p><div className="amb-tray">{tray}</div></div>
          </Reveal>
        )}
      </AnimatePresence>
    </div>
  );
}

function Doing({ words }: { words: string }) {
  return (
    <span className="point-doing">
      <AnimatePresence initial={false}>
        <motion.span
          key={words}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.32, ease: "easeOut" } }}
          exit={{ opacity: 0, transition: { duration: 0.24, ease: "easeOut" } }}
        >
          {words}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
