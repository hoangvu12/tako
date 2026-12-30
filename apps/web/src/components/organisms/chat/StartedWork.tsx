import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { AnimatePresence, PresenceContext, useIsPresent } from "motion/react";
import { ChevronDown, ChevronUp, Split, SquareTerminal, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";
import { registerDockRider } from "@/lib/composer-dock";
import { t } from "@/lib/i18n";
import { showsSteps } from "@/lib/shows-steps";
import { onlyNeedingYou, runningCount, workTree } from "@/lib/started-work";
import { rideFrom, springTiming, type SpringTiming } from "@/lib/motion-speed";
import { phoneApp } from "@/lib/store-app";
import { useStore } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { AgentsTab } from "@/components/organisms/composer/AgentsTab";
import { CommandsTab, type Command, type OutputsRead } from "@/components/organisms/composer/CommandsTab";
import { ICON, ICON_SLOT, LINE, QUIET_BUTTON, TRAILING_SLOT, useSecondsClock, useSize, useStripMotion } from "./strip-rows";
import { RollingText } from "@/components/organisms/chat/RollingText";
import { SegmentedTabs } from "@/components/organisms/chat/SegmentedTabs";
import { MotionDiv } from "@/components/molecules/SheetMotion";

type Tab = "agents" | "commands";

const NONE_READ: OutputsRead = new Map();
const openTab = new Map<string, Tab>();
const outputsRead = new Map<string, OutputsRead>();
const cardMounted = new Set<string>();
const cardDrawn = new Set<string>();
const watchers = new Set<() => void>();
const watch = (changed: () => void) => {
  watchers.add(changed);
  return () => { watchers.delete(changed); };
};
const told = () => { for (const changed of watchers) changed(); };

function open(threadId: string, tab: Tab | null) {
  if ((openTab.get(threadId) ?? null) === tab) return;
  outputsRead.delete(threadId);
  if (tab) openTab.set(threadId, tab); else openTab.delete(threadId);
  told();
}

function readOutput(threadId: string, command: Command, on: boolean) {
  const read = new Map(outputsRead.get(threadId));
  if (on) read.set(command.id, command.state); else read.delete(command.id);
  outputsRead.set(threadId, read);
  told();
}

function mark(threads: Set<string>, threadId: string, on: boolean) {
  if (threads.has(threadId) === on) return;
  if (on) threads.add(threadId); else threads.delete(threadId);
  told();
}

const useMarked = (threads: Set<string>, threadId: string) => useSyncExternalStore(watch, () => threads.has(threadId), () => false);

export const useStartedWorkJoined = (threadId: string): boolean => useMarked(cardDrawn, threadId);

const TABS: Record<Tab, { Icon: GlyphIcon; title: () => string }> = {
  agents: { Icon: Split, title: () => t("startedWork.title") },
  commands: { Icon: SquareTerminal, title: () => t("startedWork.running") },
};

function usePanel(threadId: string) {
  const { state } = useStore();
  const opened = useSyncExternalStore(watch, () => openTab.get(threadId) ?? null, () => null);
  const read = useSyncExternalStore(watch, () => outputsRead.get(threadId) ?? NONE_READ, () => NONE_READ);
  return useMemo(() => {
    const bot = state.bots.find((candidate) => candidate.tasks?.some((task) => task.threadId === threadId)), task = bot?.tasks?.find((candidate) => candidate.threadId === threadId);
    const started = workTree(state.bots, [threadId]), agents = bot && showsSteps(state.config, bot, task) ? started : onlyNeedingYou(started), commands = task?.commands ?? [];
    const running = { agents: runningCount(agents), commands: commands.filter((command) => command.state === "running").length };
    const showsCommands = running.commands > 0 || commands.some((command) => read.has(command.id));
    const tabs: Tab[] = [...(running.agents ? ["agents" as const] : []), ...(showsCommands ? ["commands" as const] : [])];
    const tab = opened && tabs.includes(opened) ? opened : tabs[0];
    return { agents, commands, read, tabs, tab, running, shown: opened !== null && tab !== undefined };
  }, [state.bots, state.config, threadId, opened, read]);
}

function TabLabel({ tab, running, named = true }: { tab: Tab; running: number; named?: boolean }) {
  const { Icon, title } = TABS[tab];
  return <span data-started-tab={tab} className="flex items-center gap-1.5">
    <span className={ICON_SLOT}><Icon size={ICON} aria-label={named ? undefined : title()} className="text-ink-secondary" /></span>
    {named && <span className="font-medium text-ink">{title()}</span>}
    {running > 0 && <RollingText text={String(running)} className={cn("font-medium", named ? "text-ink-secondary" : "text-ink")} />}
  </span>;
}

function Card({ panel, threadId, botId }: { panel: ReturnType<typeof usePanel>; threadId: string; botId: string | undefined }) {
  const played = useStripMotion();
  const now = useSecondsClock();
  const fold = () => open(threadId, null);
  const tab = panel.tab ?? "agents";
  return (
    <div className="p-1.5">
      {panel.tabs.length > 1 ? (
        <div className="flex min-h-8 items-center gap-2 px-1 touch:min-h-11">
          <SegmentedTabs tabs={panel.tabs.map((value) => ({ value, label: <TabLabel tab={value} running={panel.running[value]} /> }))}
            value={tab} onChange={(next) => open(threadId, next)} label={t("startedWork.title")} glide={played.glide} />
          <Pressable data-started-fold="" aria-label={t("chat.showLess")} onClick={fold} className={cn(TRAILING_SLOT, QUIET_BUTTON, "ml-auto text-ink-tertiary")}><ChevronDown size={ICON} aria-hidden="true" /></Pressable>
        </div>
      ) : (
        <Pressable data-started-fold="" aria-expanded="true" onClick={fold} className={cn(LINE, "pr-1 hover:bg-ink/[0.04]")}>
          <TabLabel tab={tab} running={panel.running[tab]} />
          <span aria-hidden="true" className={cn(TRAILING_SLOT, "ml-auto text-ink-tertiary")}><ChevronDown size={ICON} /></span>
        </Pressable>
      )}
      {tab === "agents"
        ? <AgentsTab key="agents" threadId={threadId} botId={botId} agents={panel.agents} now={now} />
        : <CommandsTab key="commands" threadId={threadId} commands={panel.commands} read={panel.read} onRead={(command, on) => readOutput(threadId, command, on)} now={now} />}
    </div>
  );
}

const JOINED = "rounded-t-tile border-ink/[0.12] dock-pill-active:border-ink/[0.24]";
const TUCKED = "-mb-3 rounded-t-2xl border-ink/10 pb-3";
const SKIRT = "after:pointer-events-none after:absolute after:-inset-x-[0.5px] after:top-full after:h-[50dvh] after:border-x-[0.5px] after:border-inherit after:bg-composer";

function rowsFromFoot(card: HTMLElement): Map<HTMLElement, number> {
  const fromFoot = new Map<HTMLElement, number>();
  for (const row of card.querySelectorAll<HTMLElement>("[data-tree-row], [data-tree-fold]")) {
    let top = 0;
    for (let at: HTMLElement | null = row; at && at !== card; at = at.offsetParent as HTMLElement | null) top += at.offsetTop;
    fromFoot.set(row, card.offsetHeight - top);
  }
  return fromFoot;
}

function CardBox({ joined, children }: { joined: boolean; children: ReactNode }) {
  const { fade, row, slide } = useStripMotion();
  const present = useIsPresent();
  const thereFromStart = useContext(PresenceContext)?.initial === false;
  const room = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = room.current!, inner = card.current!;
    if (!slide || typeof ResizeObserver === "undefined") return;
    let height = inner.offsetHeight, seen = thereFromStart ? height : 0, rows = rowsFromFoot(inner);
    const leaveDock = registerDockRider(outer, thereFromStart ? outer.offsetHeight : 0, slide);
    const observer = new ResizeObserver(() => {
      const heightNow = inner.offsetHeight, seenNow = outer.offsetHeight ? heightNow : 0, rowsNow = rowsFromFoot(inner);
      rideFrom(inner, "y", seenNow - seen, slide);
      for (const [line, fromFoot] of rowsNow) rideFrom(line, "y", fromFoot - (rows.get(line) ?? fromFoot) - (heightNow - height), slide);
      height = heightNow;
      seen = seenNow;
      rows = rowsNow;
    });
    observer.observe(outer);
    observer.observe(inner);
    return () => { observer.disconnect(); leaveDock(); };
  }, [slide, thereFromStart]);
  return (
    <div ref={room} className={cn("relative z-[1] flex flex-col justify-end", joined ? "[clip-path:inset(-100dvh_0_0)]" : "mx-3 [clip-path:inset(-100dvh_0_-0.75rem)]", !present && "h-0")}>
      <MotionDiv ref={card} data-started-work="" role="region" aria-label={t("startedWork.title")}
        initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={{ opacity: 0, transition: row }}
        className={cn("relative shrink-0 border-[0.5px] border-b-0 bg-composer", SKIRT, joined ? JOINED : TUCKED, !present && "[transform:translateY(100%)]")}>
        {children}
      </MotionDiv>
    </div>
  );
}

export function StartedWorkCard({ threadId, botId, joined }: { threadId: string; botId: string | undefined; joined: boolean }) {
  const panel = usePanel(threadId);
  const none = panel.tabs.length === 0;
  useEffect(() => {
    if (none) open(threadId, null);
  }, [none, threadId]);
  useEffect(() => {
    mark(cardMounted, threadId, true);
    return () => { mark(cardMounted, threadId, false); mark(cardDrawn, threadId, false); };
  }, [threadId]);
  useLayoutEffect(() => {
    if (panel.shown && joined) mark(cardDrawn, threadId, true);
  }, [panel.shown, joined, threadId]);
  return (
    <AnimatePresence initial={false} onExitComplete={() => mark(cardDrawn, threadId, false)}>
      {panel.shown && (
        <CardBox key="card" joined={joined}>
          <Card panel={panel} threadId={threadId} botId={botId} />
        </CardBox>
      )}
    </AnimatePresence>
  );
}

const PAIR_GAP = 8;
const jumpWidth = () => (phoneApp() ? 44 : 32);
export const jumpRoom = () => jumpWidth() + PAIR_GAP;
export const PILL_PART = "flex h-7 items-center rounded-full hover:bg-ink/[0.06]";
export const PILL = "chat-jump pointer-events-auto flex h-8 items-center gap-0.5 whitespace-nowrap rounded-full bg-composer p-0.5 text-[13px] text-ink shadow-lift";

function glideFromPillThatStays(row: HTMLElement, timing: SpringTiming): () => void {
  let lefts = new Map<Element, number>();
  const observer = new ResizeObserver(() => {
    const before = lefts;
    lefts = new Map([...row.children].map((pill) => [pill, (pill as HTMLElement).offsetLeft - row.offsetWidth / 2]));
    for (const pill of lefts.keys()) if (!before.has(pill)) observer.observe(pill);
    const [first, ...others] = [...lefts.keys()].filter((pill) => before.has(pill));
    if (!first) return;
    const moved = (pill: Element) => before.get(pill)! - lefts.get(pill)!;
    rideFrom(row, "x", moved(first), timing);
    for (const pill of others) rideFrom(pill, "x", moved(pill) - moved(first), timing);
  });
  observer.observe(row);
  return () => observer.disconnect();
}

export function useStartedPillShown(threadId: string): boolean {
  const panel = usePanel(threadId);
  return useMarked(cardMounted, threadId) && panel.tabs.length > 0 && !panel.shown;
}

export function StartedWorkPill({ threadId, beside, jump, jumpShown }: { threadId: string; beside?: ReactNode; jump: ReactNode; jumpShown: boolean }) {
  const panel = usePanel(threadId);
  const played = useStripMotion();
  const [pillRef, pillWidth] = useSize<HTMLDivElement>("offsetWidth");
  const shown = useStartedPillShown(threadId);
  const paired = (shown || Boolean(beside)) && jumpShown;
  const glide = played.glide ?? { duration: 0 };
  const rowRef = useCallback((row: HTMLDivElement) => played.glide ? glideFromPillThatStays(row, springTiming(played.glide.stiffness, played.glide.damping)) : undefined, [played.glide]);
  return <>
    <MotionDiv className="relative z-10" initial={false} animate={{ x: paired ? -((pillWidth ?? 0) + PAIR_GAP) / 2 : 0 }} transition={glide}>{jump}</MotionDiv>
    <AnimatePresence presenceAffectsLayout={false}>
      {(shown || beside) && (
        <MotionDiv key="pill" className="relative z-10" initial={false} animate={{ opacity: 1, transform: "translateY(0px)" }} exit={{ opacity: 0, transform: `translateY(${played.travel(8)}px)`, transition: played.leave }}>
          <div data-pill-room="" className="absolute inset-x-2 bottom-2 flex justify-center">
            <MotionDiv ref={pillRef} className="shrink-0" initial={false} animate={{ x: paired ? jumpRoom() / 2 : 0 }} transition={glide}>
              <div ref={rowRef} data-pill-row="" className="relative flex items-center gap-2">
                {beside}
                {shown && <div data-started-pill="" role="group" aria-label={t("startedWork.title")} className={PILL}>
                  {panel.tabs.map((tab) => (
                    <Pressable key={tab} aria-expanded="false" onClick={() => open(threadId, tab)} className={cn(PILL_PART, "px-2")}>
                      <TabLabel tab={tab} running={panel.running[tab]} named={panel.tabs.length === 1 && !beside} />
                    </Pressable>
                  ))}
                  <Pressable aria-label={t("usage.page.more")} aria-expanded="false" onClick={() => open(threadId, panel.tab ?? "agents")} className={cn(PILL_PART, "w-7 justify-center text-ink-tertiary")}>
                    <ChevronUp size={ICON} aria-hidden="true" />
                  </Pressable>
                </div>}
              </div>
            </MotionDiv>
          </div>
        </MotionDiv>
      )}
    </AnimatePresence>
  </>;
}
