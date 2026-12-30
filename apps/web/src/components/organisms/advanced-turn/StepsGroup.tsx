import { use, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronDown, Wrench } from "@/icons";
import type { StepsItem } from "@/lib/activity-runs";
import { shortDuration } from "@/lib/format-time";
import { t } from "@/lib/i18n";
import { failedCount, stepRows, summaryOfSteps, tallyCalls } from "@/lib/tool-call-view";
import { LiveToolsContext } from "@/hooks/use-live-tool-ids";
import { useTurnLive } from "@/state/turn-status";
import type { Message } from "@/state/store";
import { TextButton } from "@/components/atoms/TextButton";
import { Pressable } from "@/components/atoms/Pressable";
import { ChatBusyContext } from "@/components/organisms/chat/MessageActions";
import { TraceDialog } from "@/components/organisms/app-frame/lazy-screens";
import { Collapse } from "@/components/organisms/advanced-turn/Collapse";
import { LineStats } from "./ToolCallBody";
import { ToolCallRow } from "./ToolCallRow";
import "./advanced.css";

function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

const endOf = ({ at, tool }: Message): number => at + (tool?.ms ?? 0);

export function StepsGroup({ item, threadId, forceOpen = false, trace, cancelTool }: {
  item: StepsItem;
  threadId: string;
  forceOpen?: boolean;
  trace?: { id: string; at: number };
  cancelTool?: (itemId: string) => void;
}) {
  const { messages, mayBeRunning, endsTurn } = item;
  const liveIds = use(LiveToolsContext);
  const busy = use(ChatBusyContext);
  const live = mayBeRunning && busy;
  const [picked, setPicked] = useState<boolean | null>(forceOpen ? true : null);
  const [tracing, setTracing] = useState(false);
  useEffect(() => { if (forceOpen) setPicked(true); }, [forceOpen]);
  const section = useRef<HTMLElement>(null);
  const { kept, quiet } = useFoldOutOfSight(section, live, picked === null, busy);
  const open = picked ?? (live || kept);
  const id = useId();
  const tally = useMemo(() => tallyCalls(messages, liveIds), [messages, liveIds]);
  const summary = useMemo(() => summaryOfSteps(messages), [messages]);
  const now = useNow(live);
  const { status } = useTurnLive(live ? threadId : null);
  const tail = status?.activity === "command" && "tail" in status ? status.tail : undefined;
  const took = (live ? now : Math.max(...messages.map(endOf))) - messages[0]!.at;
  const showsTrace = trace && endsTurn && !live;
  return (
    <section ref={section} className="adv-turn" data-live={live ? "" : undefined} data-quiet={quiet ? "" : undefined} data-advanced-turn="" data-turn-id={item.turnId}>
      <Pressable aria-expanded={open} aria-controls={id} onClick={() => setPicked(!open)} className="adv-turn-head">
        <span className="adv-lead"><Wrench size={15} aria-hidden="true" /></span>
        <span className="adv-turn-title">{summary}</span>
        {tally.failed > 0 && <span className="adv-failed-text shrink-0">{failedCount(tally.failed)}</span>}
        <LineStats added={tally.added} removed={tally.removed} />
        <ChevronDown size={12} aria-hidden="true" className="adv-fold" />
        <span className="adv-duration">{shortDuration(took)}</span>
      </Pressable>
      <Collapse open={open} id={id} className="adv-steps">
        <Steps messages={messages} threadId={threadId} tail={tail} cancelTool={live ? cancelTool : undefined} />
        {showsTrace && <div className="flex min-h-7 items-center touch:min-h-11"><TextButton size="small" onClick={() => setTracing(true)} data-testid="view-trace">{t("advanced.viewTrace")}</TextButton></div>}
      </Collapse>
      {tracing && trace && <TraceDialog id={trace.id} at={trace.at} onClose={() => setTracing(false)} />}
    </section>
  );
}

function Steps({ messages, threadId, tail, cancelTool }: { messages: readonly Message[]; threadId: string; tail?: readonly string[]; cancelTool?: (itemId: string) => void }) {
  const liveIds = use(LiveToolsContext);
  const rows = useMemo(() => stepRows(messages, liveIds), [messages, liveIds]);
  return rows.map(({ message, view, note }) => {
    if (!view) return <div key={message.id} data-mid={message.id} className="contents"><p dir="auto" className="adv-note">{note}</p></div>;
    const itemId = message.tool?.itemId;
    return (
      <div key={message.id} data-mid={message.id} className="contents">
        <ToolCallRow view={view} source={{ threadId, messageId: message.id }} clipped={message.tool?.clipped} saved={message.tool?.savedOutput}
          liveTail={view.kind === "command" && view.state === "running" ? tail : undefined}
          onCancel={itemId && cancelTool ? () => cancelTool(itemId) : undefined} />
      </div>
    );
  });
}

function useFoldOutOfSight(section: RefObject<HTMLElement | null>, live: boolean, automatic: boolean, turnGoesOn: boolean): { kept: boolean; quiet: boolean } {
  const [kept, setKept] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [wasLive, setWasLive] = useState(live);
  const before = useRef({ height: 0, scroll: 0 });
  if (wasLive !== live) {
    setWasLive(live);
    if (wasLive && !live && automatic && !turnGoesOn) setKept(true);
  }
  useEffect(() => {
    const box = section.current, scroller = box?.closest(".glass-scroller");
    if (!kept || !automatic || !box || !scroller) return;
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry || entry.isIntersecting || entry.boundingClientRect.bottom > (entry.rootBounds?.top ?? 0)) return;
      before.current = { height: scroller.scrollHeight, scroll: scroller.scrollTop };
      setQuiet(true);
      setKept(false);
    }, { root: scroller });
    watch.observe(box);
    return () => watch.disconnect();
  }, [kept, automatic, section]);
  useLayoutEffect(() => {
    const box = section.current, scroller = box?.closest(".glass-scroller");
    if (!quiet || !box || !scroller) return;
    scroller.scrollTop = before.current.scroll - (before.current.height - scroller.scrollHeight);
    const frame = requestAnimationFrame(() => setQuiet(false));
    return () => cancelAnimationFrame(frame);
  }, [quiet, section]);
  return { kept, quiet };
}
