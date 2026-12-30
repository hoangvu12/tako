import { use, useContext, useId, useState, type ReactNode } from "react";
import { ChevronRight, Loader2, Split } from "@/icons";
import { cn } from "@/lib/cn";
import type { EventLine, LineIcon, LineOpens, LinePart, NamedBot } from "@/lib/event-of";
import { openThread, StoreContext, useStore, type Bot } from "@/state/store";
import { openBot } from "@/state/thread-navigation";
import { openBotSettingsPage, openKnownJob } from "@/components/organisms/bot-panel/panel-link";
import { appLogo } from "@/components/organisms/connect-apps/logos";
import { BotName, BotsCounted, NameFace } from "@/components/atoms/tako/BotName";
import { Pressable } from "@/components/atoms/Pressable";
import { Icon } from "@/components/atoms/icons/Icon";
import { ServiceTile } from "@/components/atoms/icons/ServiceIcon";
import { TileStack } from "@/components/molecules/TileStack";
import { useOpenHelper } from "@/components/organisms/right-side/use-open-helper";
import { ChatRowsContext } from "./chat-rows-context";

const ROW = "flex min-h-6 w-full min-w-0 flex-col items-center gap-1 text-small tracking-[0.01em]";
const LINE = "flex min-h-6 max-w-full min-w-0 items-center gap-1.5 rounded-full px-2";
const COLUMN_ROW = "flex w-full min-w-0 flex-col text-label leading-5";
const COLUMN_LINE = "flex min-h-[30px] w-full min-w-0 items-center gap-2 rounded-lg p-1 text-start touch:min-h-11";
const PRESSABLE = "cursor-pointer transition-[background-color,color] duration-[120ms] ease-out hover:bg-menu-hover active:bg-menu-active focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-focus motion-reduce:transition-none";

const asDrawn = ({ botId, name }: NamedBot, bots: readonly Bot[]) =>
  bots.find((one) => botId ? one.id === botId : one.name === name) ?? { name, color: "blue" as const };

function LineFace({ icon, bots }: { icon: LineIcon; bots: readonly Bot[] }) {
  if (icon.kind === "app") {
    const logo = appLogo(icon.art.label);
    return logo ? <img src={logo.src} alt="" draggable={false} width={14} height={14} className="max-w-none shrink-0 object-contain" /> : <ServiceTile size={16} card={icon.art} />;
  }
  if (icon.kind === "apps") return <TileStack size={16} under="var(--color-app)" tiles={icon.art} />;
  if (icon.kind === "glyph") return icon.name === "subagent" ? <Split size={13} aria-hidden="true" /> : <Icon name={icon.name} size={13} />;
  return <NameFace bot={asDrawn(icon, bots)} />;
}

export function WordsWithFaces({ parts, nameInk = "text-ink", faceless = false }: { parts: readonly LinePart[]; nameInk?: string; faceless?: boolean }) {
  const bots = useContext(StoreContext)?.state.bots ?? [];
  return parts.map((part, index) => {
    if (typeof part === "string") return part;
    if (faceless || !part.bots) return <span key={index} className={cn("font-medium", nameInk)}>{part.words}</span>;
    const drawn = part.bots.map((bot) => asDrawn(bot, bots));
    return drawn.length === 1
      ? <BotName key={index} bot={drawn[0]!} className={nameInk}>{part.words}</BotName>
      : <BotsCounted key={index} bots={drawn} className={nameInk}>{part.words}</BotsCounted>;
  });
}

type Leads = Extract<LineOpens, { kind: "thread" }>;
type LeadsToBot = Extract<LineOpens, { kind: "bot" | "settings" | "job" }>;

function useLineOpener(opens: Leads): () => void {
  const { state, dispatch } = useStore();
  const openHelper = useOpenHelper();
  return () => {
    if (!state.bots.some((bot) => bot.tasks?.some((task) => task.threadId === opens.threadId))) return void openThread(dispatch, opens, state);
    openHelper(opens);
  };
}

interface RowProps {
  line: EventLine;
  botId: string;
  behind?: ReactNode;
  beside?: ReactNode;
  onPress?: () => void;
  forceOpen?: boolean;
  data: { [data: `data-${string}`]: string | undefined };
}

function LeadingRow({ opens, ...row }: RowProps & { opens: Leads }) {
  return <Row {...row} leads={useLineOpener(opens)} />;
}

function BotLeadingRow({ opens, ...row }: RowProps & { opens: LeadsToBot }) {
  const store = useContext(StoreContext);
  const bot = store?.state.bots.find((one) => one.id === (opens.kind === "job" ? row.botId : opens.botId));
  const leads = !store || !bot ? undefined
    : opens.kind === "job" ? () => openKnownJob(store.dispatch, bot.id, opens.job)
    : opens.kind === "settings" ? () => openBotSettingsPage(store.dispatch, bot.id) : () => void openBot(store.dispatch, bot);
  return <Row {...row} leads={leads} />;
}

function Row({ line, behind, beside, data, onPress, forceOpen = false, leads = onPress }: RowProps & { leads?: () => void }) {
  const bots = useContext(StoreContext)?.state.bots ?? [];
  const [unfolded, setUnfolded] = useState(forceOpen);
  if (forceOpen && !unfolded) setUnfolded(true);
  const behindId = useId();
  const inColumn = use(ChatRowsContext)?.showToolCalls === true;
  const named = line.parts?.flatMap((part) => typeof part === "string" ? [] : part.bots ?? []) ?? [];
  const icon = line.icon ?? (inColumn && named.length === 1 ? { kind: "bot" as const, ...named[0]! } : null);
  const folded = behind ?? (line.opens?.kind === "text" ? <p dir="auto" className={cn("max-w-[min(34rem,100%)] select-text break-words whitespace-pre-line text-ink-secondary", !inColumn && "text-center text-balance")}>{line.opens.text}</p> : null);
  const press = leads ?? (folded ? () => setUnfolded((open) => !open) : undefined);
  const body = (
    <>
      {(icon || inColumn) && <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center", inColumn ? "me-0.5 size-5" : "h-4 min-w-4", icon?.kind === "bot" && "[&>.name-face]:mx-0!")}>{icon && <LineFace icon={icon} bots={bots} />}</span>}
      <span dir="auto" className="-my-1 min-w-0 truncate py-1">{line.parts ? <WordsWithFaces parts={line.parts} nameInk={line.tone === "failed" ? "" : undefined} faceless={icon?.kind === "bot"} /> : line.words}</span>
      {line.ring && <Loader2 size={12} aria-hidden="true" className="shrink-0 animate-spin text-success" />}
      {line.arrow && press && <ChevronRight size={12} aria-hidden="true" className={cn("shrink-0 rtl:-scale-x-100", !leads && unfolded && "rotate-90 rtl:rotate-90")} />}
    </>
  );
  const shape = inColumn ? cn(COLUMN_LINE, beside && "w-auto") : LINE;
  const tone = line.tone === "failed" ? "text-danger" : "text-ink-secondary";
  return (
    <div {...data} data-event-line="" data-line-tone={line.tone} aria-busy={line.ring || undefined} className={inColumn ? COLUMN_ROW : ROW}>
      <div className={cn("flex max-w-full min-w-0 items-center gap-0.5", !inColumn && "justify-center")}>
        {press
          ? <Pressable title={leads ? line.words : undefined} onClick={press} data-thread-chip={line.opens?.kind === "thread" ? line.opens.threadId : undefined}
              {...(leads ? {} : { "aria-expanded": unfolded, "aria-controls": unfolded ? behindId : undefined })}
              className={cn(shape, tone, PRESSABLE, line.tone !== "failed" && "hover:text-ink")}>{body}</Pressable>
          : <span title={line.words} className={cn(shape, tone)}>{body}</span>}
        {beside}
      </div>
      {!leads && unfolded && folded && <div id={behindId} className={cn("flex w-full min-w-0 flex-col", inColumn ? "ps-[34px] pt-1 pb-2" : "items-center gap-1 pt-1")}>{folded}</div>}
    </div>
  );
}

export function EventRow({ line, botId, behind, beside, onPress, forceOpen, ...data }: Omit<RowProps, "data"> & RowProps["data"]) {
  const opens = line.opens;
  const row = { line, botId, behind, beside, onPress, forceOpen, data };
  if (opens?.kind === "bot" || opens?.kind === "settings" || opens?.kind === "job") return <BotLeadingRow {...row} opens={opens} />;
  return opens?.kind === "thread" ? <LeadingRow {...row} opens={opens} /> : <Row {...row} />;
}
