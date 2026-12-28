import { useId, useRef, useState, type ComponentType } from "react";
import {
  AppWindow, Bot, Brain, Camera, ChevronRight, Eye, FilePen, FileText, FileUp, Folder, Globe, Lightbulb, Link, ListChecks,
  MousePointerClick, Search, Square, SquareTerminal, Trash2, Wrench,
} from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { formatDuration, type CallKind, type CallView } from "@/lib/tool-call-view";
import { placeLabelKey, type Place } from "@/lib/place";
import { IconButton } from "@/components/atoms/IconButton";
import { Pressable } from "@/components/atoms/Pressable";
import type { MessageAttachmentContext } from "@/components/organisms/attachments/message-file";
import { PlaceIcon } from "@/components/organisms/chat/PlaceIcon";
import { Collapse } from "@/components/organisms/advanced-turn/Collapse";
import { LineStats, ToolCallBody, type SavedOutput } from "./ToolCallBody";
import { useWholeToolOutput } from "@/state/server-data/finished-in-chat";
import { SiteIcon, SiteStack } from "./Sources";
import "./advanced.css";

type IconComponent = ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean | "true" }>;

const KIND_ICON: Record<CallKind, IconComponent> = {
  command: SquareTerminal, read: FileText, edit: FilePen, write: FileUp, delete: Trash2, search: Search, list: Folder, web: Globe,
  fetch: Link, browser: MousePointerClick, screen: Camera, program: AppWindow, look: Eye, job: ListChecks, plan: ListChecks, agent: Bot, think: Lightbulb, memory: Brain, tool: Wrench,
};

export function KindIcon({ kind }: { kind: CallKind }) {
  const Glyph = KIND_ICON[kind];
  return <Glyph size={14} aria-hidden="true" className="adv-icon" />;
}

function StatusWord({ view }: { view: CallView }) {
  if (view.state === "unknown") return <span className="adv-meta">{t("advanced.noResult")}</span>;
  if (view.state === "failed") return <span className="adv-meta adv-failed-text">{t("advanced.failed")}</span>;
  if (view.state === "stopped") return <span className="adv-meta">{t("advanced.stopped")}</span>;
  if (view.state === "running") return <span className="sr-only">{t("toolDetail.running")}</span>;
  return null;
}

const statusKey = (view: CallView) => view.state === "running" ? "toolDetail.running" : view.state === "failed" ? "toolDetail.failed" : view.state === "stopped" ? "advanced.stopped" : view.state === "unknown" ? "toolDetail.unverified" : "toolDetail.completed";

export function ToolCallRow({ view, source, clipped, saved, place, liveTail, onCancel }: {
  view: CallView;
  source?: MessageAttachmentContext;
  clipped?: boolean;
  saved?: SavedOutput;
  place?: Place | null;
  liveTail?: readonly string[];
  onCancel?: () => void;
}) {
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? Boolean(liveTail?.length);
  const wanted = open && clipped ? source : undefined;
  const whole = useWholeToolOutput(wanted, view.output);
  const full = wanted ? whole : null;
  const lastTail = useRef<readonly string[] | undefined>(undefined);
  if (liveTail?.length) lastTail.current = liveTail;
  const shownTail = picked === null ? lastTail.current : liveTail;
  const id = useId();
  return (
    <div className="adv-call" data-state={view.state} data-kind={view.kind} data-call-id={source?.messageId} data-testid="tool-activity">
      <Pressable
        aria-expanded={open}
        aria-controls={id}
        aria-label={t("toolDetail.label", { name: [view.verb, view.target].filter(Boolean).join(" "), status: t(statusKey(view)) })}
        onClick={() => setPicked(!open)}
        className="adv-row"
      >
        {(view.kind === "fetch" || view.kind === "browser") && view.sources?.length === 1 ? <SiteIcon url={view.sources[0]!.url} /> : <KindIcon kind={view.kind} />}
        <span className="adv-main">
          {place && <PlaceIcon place={place} size={13} className="shrink-0 opacity-70" role="img" aria-label={t(placeLabelKey(place))} data-testid="tool-place" />}
          <span className={cn("adv-verb", view.state === "running" && "adv-shimmer")}>{view.verb}</span>
          {view.target && <span dir="auto" className={cn("adv-target", view.code && "adv-target-code")}>{view.target}</span>}
          <StatusWord view={view} />
        </span>
        {view.kind === "web" && view.sources?.length ? <span className="adv-stats"><SiteStack sources={view.sources} /></span> : <LineStats added={view.added} removed={view.removed} />}
        <span className="adv-duration">{formatDuration(view.ms) ?? ""}</span>
        <ChevronRight size={13} aria-hidden="true" className="adv-chevron rtl:-scale-x-100" />
      </Pressable>
      {onCancel && view.state === "running" && (
        <IconButton square size="tight" label={t("toolDetail.stopTool")} data-testid="tool-cancel" onClick={onCancel} className="absolute end-5 top-0.5 touch:top-2.5">
          <Square size={10} fill="currentColor" aria-hidden="true" />
        </IconButton>
      )}
      <Collapse open={open} id={id}>
        <ToolCallBody view={view} full={full} saved={saved} liveTail={shownTail} frozen={picked === null && !liveTail?.length && Boolean(lastTail.current)} />
      </Collapse>
    </div>
  );
}
