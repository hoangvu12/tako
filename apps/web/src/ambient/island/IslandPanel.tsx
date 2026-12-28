import { AnimatePresence } from "motion/react";
import { BareButton } from "@/components/atoms/BareButton";
import { Check, Plus } from "@/icons";
import { AskTray, Reveal, lineOf, useAnswerField, useAnswers } from "../asks";
import { isBusy, rankBots, shortAgo } from "../mood";
import { say, type AmbientLabels } from "../say";
import { attention, dotOf, isFresh, newsOf } from "../seen";
import { BotMark, useNow } from "../shared";
import type { AmbientAct, AmbientBot, AmbientBridge } from "../types";

export interface IslandPanelProps {
  bots: readonly AmbientBot[];
  seen: ReadonlySet<string>;
  see: (bot: AmbientBot) => void;
  cheer: number;
  labels: AmbientLabels;
  lang: string;
  isOpen: boolean;
  bridge: AmbientBridge;
  onPin: (pinned: boolean) => void;
}

export function IslandPanel({ bots, seen, see, cheer, labels, lang, isOpen, bridge, onPin }: IslandPanelProps) {
  const { sent, poseOf, act } = useAnswers(bots, (next) => bridge.act(next));
  const now = useNow(isOpen);
  const byId = new Map(bots.map((bot) => [bot.id, bot]));
  const cells = rankBots(attention(bots, seen)).map(({ id, status }) => ({ bot: byId.get(id)!, calmStatus: status }));
  const openBot = (bot: AmbientBot) => {
    see(bot);
    bridge.open(bot.id, bot.threadId);
  };
  const newBot = say(labels, "newBot");

  return (
    <div className="amb-panel-body amb-strip-wrap">
      <ul className="amb-strip" aria-label={say(labels, "island")}>
        {cells.map(({ bot, calmStatus }, index) => {
          const news = newsOf(bot, seen), dot = dotOf(bot, news);
          const { word, line } = statusOf(bot, seen, labels, shortAgo(bot.at, now, lang, say(labels, "now")));
          return (
            <li key={bot.id} className="amb-strip-cell" data-row={bot.id} data-status={calmStatus}>
              <BareButton className="amb-strip-bot" aria-label={[say(labels, "open", { name: bot.name }), line].filter(Boolean).join(". ")} onClick={() => openBot(bot)}>
                <span className="amb-strip-mark">
                  <span className="amb-lift">
                    <BotMark bot={bot} size={28} state={poseOf(bot, seen)} animated={isOpen} awake={isOpen} shown={isOpen} index={index} cheer={cheer} />
                  </span>
                  {news === "ask" && <span className="amb-bubble" data-kind="ask" aria-hidden>{Math.max(1, bot.asks)}</span>}
                  {news === "error" && <span className="amb-bubble" data-kind="error" aria-hidden>!</span>}
                  {dot && <span className="amb-state-dot" data-state={dot} aria-hidden />}
                </span>
                <span className="amb-strip-name" aria-hidden>{bot.name}</span>
                <span className="amb-strip-state" data-status={bot.status} aria-hidden>{word}</span>
              </BareButton>
            </li>
          );
        })}
        <li className="amb-strip-cell">
          <BareButton className="amb-strip-plus" aria-label={newBot} title={newBot} onClick={() => bridge.act({ kind: "new-bot" })}>
            <Plus size={16} strokeWidth={1.5} aria-hidden />
          </BareButton>
        </li>
      </ul>
      <AnimatePresence initial={false}>
        {cells.filter(({ bot }) => bot.status === "needs-you").map(({ bot }) => (
          <Reveal key={bot.id}>
            <Ask bot={bot} labels={labels} isOpen={isOpen} sent={sent.has(bot.id)} onAct={(next) => act(bot, next)} onOpen={() => openBot(bot)} onPin={onPin} />
          </Reveal>
        ))}
      </AnimatePresence>
    </div>
  );
}

function statusOf(bot: AmbientBot, seen: ReadonlySet<string>, labels: AmbientLabels, ago: string): { word: string; line: string } {
  const status = say(labels, bot.status);
  if (bot.status === "needs-you") return { word: say(labels, "waiting") || status, line: status };
  if (isBusy(bot.status)) return { word: status, line: status };
  if (!isFresh(bot, seen)) return { word: ago, line: ago };
  return { word: status, line: bot.status === "done" ? [status, ago].filter(Boolean).join(" ") : status };
}

interface AskProps {
  bot: AmbientBot;
  labels: AmbientLabels;
  isOpen: boolean;
  sent: boolean;
  onAct: (act: AmbientAct) => void;
  onOpen: () => void;
  onPin: (pinned: boolean) => void;
}

function Ask({ bot, labels, isOpen, sent, onAct, onOpen, onPin }: AskProps) {
  const { isAnswering, setAnswering } = useAnswerField(bot, isOpen);
  const answer = (act: AmbientAct) => { setAnswering(false); onAct(act); };
  return (
    <div className="amb-ask" data-ask={bot.id}>
      <p className="amb-ask-line" dir="auto">
        <span className="amb-ask-name">{bot.name}</span>
        {sent ? <span className="amb-ask-sent"><Check size={12} strokeWidth={2.25} aria-hidden />{say(labels, "sent")}</span> : <span>{lineOf(bot, labels)}</span>}
      </p>
      {!sent && <div className="amb-tray"><AskTray bot={bot} labels={labels} isAnswering={isAnswering} onAnswering={setAnswering} onAct={answer} onOpen={onOpen} onPin={onPin} /></div>}
    </div>
  );
}
