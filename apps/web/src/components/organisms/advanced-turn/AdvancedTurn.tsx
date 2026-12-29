import { use, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronRight, CircleAlert, CircleCheck, FolderOpen, LoaderCircle } from "@/icons";
import { isAnsweredCard } from "@/lib/activity-runs";
import type { Message } from "@/state/store";
import { useTurnLive } from "@/state/turn-status";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { formatElapsed } from "@/lib/working-time";
import { exploreParts, failedCount, formatDuration, groupCalls, stepCount, tallyCalls, type CallView, type StepGroup } from "@/lib/tool-call-view";
import { LiveToolsContext } from "@/hooks/use-live-tool-ids";
import { TextButton } from "@/components/atoms/TextButton";
import { Pressable } from "@/components/atoms/Pressable";
import { CardInTurn } from "@/components/organisms/chat/CardInTurn";
import { ChatBusyContext } from "@/components/organisms/chat/MessageActions";
import { settledCardLeavesNothing } from "@/components/organisms/message-cards/OptionsCardRow";
import { TraceDialog } from "@/components/organisms/app-frame/lazy-screens";
import { Collapse } from "@/components/organisms/advanced-turn/Collapse";
import { LineStats } from "./ToolCallBody";
import { ToolCallRow } from "./ToolCallRow";
import "./advanced.css";

function useElapsed(since: number, on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [on]);
  return Math.max(0, now - since);
}

type TurnPart = { kind: "steps"; id: string; messages: Message[] } | { kind: "card"; id: string; message: Message };

function turnParts(messages: readonly Message[]): TurnPart[] {
  const parts: TurnPart[] = [];
  for (const message of messages) {
    const last = parts.at(-1);
    if (isAnsweredCard(message)) {
      if (!settledCardLeavesNothing(message)) parts.push({ kind: "card", id: message.id, message });
    } else if (last?.kind === "steps") last.messages.push(message);
    else parts.push({ kind: "steps", id: message.id, messages: [message] });
  }
  return parts;
}

export function AdvancedTurn({ turnId, messages, label, startedAt, unended = false, threadId, forceOpen = false, trace, cancelTool }: {
  turnId: string;
  messages: Message[];
  label: string;
  startedAt: number;
  unended?: boolean;
  threadId: string;
  forceOpen?: boolean;
  trace?: { id: string; at: number };
  cancelTool?: (itemId: string) => void;
}) {
  const liveIds = use(LiveToolsContext);
  const busy = use(ChatBusyContext);
  const live = unended && busy;
  const [picked, setPicked] = useState<boolean | null>(forceOpen ? true : null);
  const [tracing, setTracing] = useState(false);
  useEffect(() => { if (forceOpen) setPicked(true); }, [forceOpen]);
  const section = useRef<HTMLElement>(null);
  const { kept, quiet } = useFoldOutOfSight(section, live, picked === null);
  const open = picked ?? (live || kept);
  const id = useId();
  const parts = useMemo(() => turnParts(messages), [messages]);
  const stepsId = (part: TurnPart) => `${id}-${part.id}`;
  const tally = useMemo(() => tallyCalls(messages, liveIds), [messages, liveIds]);
  const elapsed = useElapsed(startedAt, live);
  const status = useTurnLive(live ? threadId : null);
  const title = live ? t("advanced.workingFor", { elapsed: formatElapsed(elapsed) }) : label;
  const now = live ? status.label : undefined;
  const tail = status.status?.activity === "command" && "tail" in status.status ? status.status.tail : undefined;
  const Mark = live ? LoaderCircle : tally.failed ? CircleAlert : CircleCheck;
  return (
    <section ref={section} className="adv-turn" data-live={live ? "" : undefined} data-quiet={quiet ? "" : undefined} data-advanced-turn="" data-turn-id={turnId}>
      <div className="adv-turn-bar">
        <Pressable aria-expanded={open} aria-controls={parts.filter((part) => part.kind === "steps").map(stepsId).join(" ")} onClick={() => setPicked(!open)} className="adv-turn-head">
          <Mark size={14} aria-hidden="true" className={cn("adv-icon", live && "adv-spin", !live && tally.failed > 0 && "adv-failed-text")} />
          <span className={cn("adv-turn-title", live && "adv-shimmer")}>{title}</span>
          {now && <span dir="auto" className="adv-turn-now">{now}</span>}
          <span className="adv-meta">{stepCount(tally.steps)}</span>
          {(tally.added || tally.removed) ? <LineStats added={tally.added} removed={tally.removed} /> : null}
          {tally.failed > 0 && <span className="adv-meta adv-failed-text">{failedCount(tally.failed)}</span>}
          <ChevronRight size={13} aria-hidden="true" className="adv-chevron rtl:-scale-x-100" />
        </Pressable>
        {trace && !live && <TextButton size="small" onClick={() => setTracing(true)} data-testid="view-trace" className="max-sm:hidden">{t("advanced.viewTrace")}</TextButton>}
      </div>
      {now && <p dir="auto" className="adv-turn-now-line">{now}</p>}
      {parts.map((part) => part.kind === "card" ? <CardInTurn key={part.id} message={part.message} /> : (
        <Collapse key={part.id} open={open} id={stepsId(part)} className="adv-steps">
          <Steps messages={part.messages} explore={!live && !kept} threadId={threadId} tail={tail} cancelTool={live ? cancelTool : undefined} />
        </Collapse>
      ))}
      {trace && !live && (
        <Collapse open={open} id={`${id}-trace`}>
          <div className="hidden min-h-11 items-center ps-[calc(var(--adv-indent)-6px)] max-sm:flex"><TextButton size="small" onClick={() => setTracing(true)}>{t("advanced.viewTrace")}</TextButton></div>
        </Collapse>
      )}
      {tracing && trace && <TraceDialog id={trace.id} at={trace.at} onClose={() => setTracing(false)} />}
    </section>
  );
}

function Steps({ messages, explore, threadId, tail, cancelTool }: { messages: readonly Message[]; explore: boolean; threadId: string; tail?: readonly string[]; cancelTool?: (itemId: string) => void }) {
  const liveIds = use(LiveToolsContext);
  const groups = useMemo(() => groupCalls(messages, liveIds, { explore }), [messages, liveIds, explore]);
  return groups.map((group) => (
    <StepGroupRow key={group.kind === "explore" ? group.id : group.message.id} group={group} threadId={threadId} cancelTool={cancelTool}
      liveTail={group.kind === "call" && group.view.kind === "command" && group.view.state === "running" ? tail : undefined} />
  ));
}

function useFoldOutOfSight(section: RefObject<HTMLElement | null>, live: boolean, automatic: boolean): { kept: boolean; quiet: boolean } {
  const [kept, setKept] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [wasLive, setWasLive] = useState(live);
  const before = useRef({ height: 0, scroll: 0 });
  if (wasLive !== live) {
    setWasLive(live);
    if (wasLive && !live && automatic) setKept(true);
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

function StepGroupRow({ group, threadId, liveTail, cancelTool }: { group: StepGroup; threadId: string; liveTail?: readonly string[]; cancelTool?: (itemId: string) => void }) {
  if (group.kind === "note") return <div data-mid={group.message.id} className="contents"><p dir="auto" className="adv-note">{group.text}</p></div>;
  if (group.kind === "explore") return <ExploreGroup items={group.items} threadId={threadId} />;
  const itemId = group.message.tool?.itemId;
  return (
    <div data-mid={group.message.id} className="contents">
      <ToolCallRow view={group.view} source={{ threadId, messageId: group.message.id }} clipped={group.message.tool?.clipped} saved={group.message.tool?.savedOutput} liveTail={liveTail}
        onCancel={itemId && cancelTool ? () => cancelTool(itemId) : undefined} />
    </div>
  );
}

function ExploreGroup({ items, threadId }: { items: Array<{ message: Message; view: CallView }>; threadId: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const running = items.some((item) => item.view.state === "running");
  const verb = t(running ? "advanced.group.exploring" : "advanced.group.explored");
  const total = items.reduce((sum, item) => sum + (item.view.ms ?? 0), 0);
  const duration = items.some((item) => item.view.ms !== undefined) ? formatDuration(total) : undefined;
  return (
    <div className="adv-call adv-explore" data-state={running ? "running" : "done"} data-call-id={`explore:${items[0]!.message.id}`}>
      <Pressable aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)} className="adv-row">
        <FolderOpen size={14} aria-hidden="true" className="adv-icon" />
        <span className="adv-main">
          <span className={cn("adv-verb", running && "adv-shimmer")}>{verb}</span>
          <span className="adv-target">{exploreParts(items.map((item) => item.view))}</span>
        </span>
        <span className="adv-stats" />
        <span className="adv-duration">{duration ?? ""}</span>
        <ChevronRight size={13} aria-hidden="true" className="adv-chevron rtl:-scale-x-100" />
      </Pressable>
      <Collapse open={open} id={id} className="adv-nested">
        {items.map((item) => (
          <div key={item.message.id} data-mid={item.message.id} className="contents">
            <ToolCallRow view={item.view} source={{ threadId, messageId: item.message.id }} clipped={item.message.tool?.clipped} saved={item.message.tool?.savedOutput} />
          </div>
        ))}
      </Collapse>
    </div>
  );
}
