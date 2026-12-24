import { useEffect, useState } from "react";

import { openExternalLink } from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

import type { AppUpdateBridge, AppUpdateState } from "../../../desktop/app-update.mjs";
import { AlertTriangle, Download, RotateCw } from "../icons";
import { SIMPLE_TOP_BUTTON } from "./SidebarSimpleTop";
import { UpdatedDialog } from "./UpdatedDialog";
import { RELEASES_PAGE } from "../../../../packages/shared/release-notes";

/** this app's own updater, wherever main gives this page one (apps/desktop/preload.cjs) */
function ownBridge() {
  return window.duskDesktop?.appUpdate;
}

function restartInto(bridge: AppUpdateBridge, setRestarting: (on: boolean) => void) {
  setRestarting(true);
  void bridge.restart().then(ok => { if (!ok) setRestarting(false); }, () => setRestarting(false));
}

export type SpotState =
  | { kind: "idle" }
  | { kind: "checking"; version: null }
  | { kind: "restart"; version: string; restarting: boolean }
  | { kind: "available"; version: string }
  | { kind: "downloading"; version: string; percent: number | null }
  | { kind: "retrying"; version: string; percent: number | null }
  | { kind: "failed"; version: string }
  | { kind: "move"; version: string }
  | { kind: "manual"; version: string };

/** what the spot shows for main's update state; `asked`: the person pressed it, and the download it started has not failed */
export function spotFor(update: AppUpdateState, asked: boolean, restarting: boolean): SpotState {
  const ready = update.ready;
  if (ready) return { kind: "restart", version: ready, restarting };
  const version = update.available ?? null;
  const percent = update.progress == null ? null : Math.round(update.progress * 100);
  if (version && update.blocked === "move") return { kind: "move", version };
  if (version && percent !== null && !update.retrying) return { kind: "downloading", version, percent };
  if (update.manual) return { kind: "manual", version: update.manual.version };
  if (version) {
    if (update.retrying) return { kind: "retrying", version, percent };
    if (percent !== null || asked) return { kind: "downloading", version, percent };
    if (update.failed && !update.checking) return { kind: "failed", version };
    return { kind: "available", version };
  }
  if (asked) return { kind: "checking", version: null };
  return { kind: "idle" };
}

export function useSidebarSpot(bridge: AppUpdateBridge | undefined = ownBridge()) {
  const [update, setUpdate] = useState<AppUpdateState>({ ready: null });
  const [asked, setAsked] = useState(false);
  const [restarting, setRestarting] = useState(false);
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    let heard = false;
    const unsubscribe = bridge.onState(state => { if (active) { heard = true; setUpdate(state); } });
    void bridge.state().then(state => { if (active && !heard) setUpdate(state); }, () => {});
    return () => { active = false; unsubscribe(); };
  }, [bridge]);
  const ready = update.ready;
  useEffect(() => {
    if (!bridge || !asked || !ready) return;
    setAsked(false);
    restartInto(bridge, setRestarting);
  }, [bridge, asked, ready]);

  const spot: SpotState = bridge ? spotFor(update, asked, restarting) : { kind: "idle" };

  const act = () => {
    if (!bridge) return;
    if (spot.kind === "restart") return restartInto(bridge, setRestarting);
    if (spot.kind === "failed" || spot.kind === "manual") return void (bridge.open ? bridge.open() : openExternalLink(RELEASES_PAGE));
    if (spot.kind === "move") return void bridge.move?.();
    if (spot.kind !== "available") return;
    setAsked(true);
    void bridge.download?.().then(found => { if (!found) setAsked(false); }, () => setAsked(false));
  };
  return { spot, act, updated: bridge ? update.updated ?? null : null, seen: () => void bridge?.seen?.(), bridge };
}

type Shown = Exclude<SpotState, { kind: "idle" }>;

const NEWS = { wantsPress: true, color: "text-accent-text" };
const WORKING = { wantsPress: false, color: "text-accent-text" };
const WARNING = { wantsPress: false, color: "text-warning" };
const LOOK = {
  available: { icon: Download, ...NEWS },
  manual: { icon: Download, ...NEWS },
  restart: { icon: RotateCw, ...NEWS },
  downloading: { icon: Download, ...WORKING },
  retrying: { icon: RotateCw, ...WORKING },
  checking: { icon: RotateCw, wantsPress: false, color: "text-ink-secondary" },
  failed: { icon: AlertTriangle, ...WARNING },
  move: { icon: AlertTriangle, ...WARNING },
} as const;

function spotWords(spot: Shown): { title: string; hint?: string } {
  switch (spot.kind) {
    case "available": return { title: t("appUpdate.available") };
    case "manual": return { title: t("appUpdate.downloadUpdate"), hint: t("appUpdate.manualHint", { version: spot.version }) };
    case "restart": return { title: t("appUpdate.restart"), hint: t("appUpdate.title", { version: spot.version }) };
    case "downloading": return { title: t("appUpdate.downloadingShort") };
    case "retrying": return { title: t("appUpdate.retrying"), hint: t("appUpdate.retryingHint") };
    case "checking": return { title: t("appUpdate.checking") };
    case "failed": return { title: t("appUpdate.failed"), hint: t("appUpdate.failedHint", { version: spot.version }) };
    case "move": return { title: t("appUpdate.move"), hint: t("appUpdate.moveHint", { app: productName() }) };
  }
}

type SpotLook = { className?: string; round?: boolean };

export function SidebarSpot({ bridge, ...look }: SpotLook & { bridge?: AppUpdateBridge }) {
  return <SpotView {...look} state={useSidebarSpot(bridge ?? ownBridge())} />;
}

export function SpotView({ className, round = false, state }: SpotLook & { state: ReturnType<typeof useSidebarSpot> }) {
  const { spot, act, updated, seen, bridge } = state;
  return <>
    {bridge && <UpdatedDialog updated={updated} seen={seen} />}
    {spot.kind !== "idle" && <UpdateButton spot={spot} act={act} round={round} className={className} />}
  </>;
}

function UpdateButton({ spot, act, round, className }: { spot: Shown; act: () => void; round: boolean; className?: string }) {
  const { title, hint } = spotWords(spot);
  const { icon: Glyph, color, wantsPress } = LOOK[spot.kind];
  const restarting = spot.kind === "restart" && spot.restarting;
  const downloads = "percent" in spot;
  const percent = downloads ? spot.percent : null;
  return (
    <button
      type="button"
      data-sidebar-spot="update"
      data-app-update-state={spot.kind}
      aria-label={round ? title : undefined}
      title={round ? title : hint}
      aria-busy={spot.kind === "downloading" || spot.kind === "retrying" || spot.kind === "checking" || restarting || undefined}
      disabled={restarting}
      onClick={act}
      className={cn(SIMPLE_TOP_BUTTON, "relative disabled:cursor-progress", !round && "h-9 w-full gap-2 overflow-hidden px-4 text-[13px] font-medium leading-5 tracking-[0.01em]", color, className)}
    >
      <Glyph size={16} aria-hidden="true" className="shrink-0" />
      {!round && <span className="min-w-0 truncate">{title}</span>}
      {!round && downloads && <span data-widest={t("appUpdate.percent", { percent: 100 })} className="grid shrink-0 text-start font-normal tabular-nums text-ink-secondary after:invisible after:h-0 after:content-[attr(data-widest)]">
        {percent !== null && t("appUpdate.percent", { percent })}
      </span>}
      {percent !== null && (round
        ? <svg aria-hidden="true" viewBox="0 0 40 40" className="absolute -inset-px size-10 -rotate-90 fill-none stroke-accent stroke-2">
          <circle cx="20" cy="20" r="19" pathLength="100" strokeDasharray={`${percent} 100`} strokeLinecap="round" />
        </svg>
        : <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-accent transition-transform duration-300 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${percent / 100})` }} />)}
      {round && wantsPress && !restarting && <span aria-hidden="true" className="absolute right-px top-px size-2.5 rounded-full bg-accent ring-2 ring-panel" />}
    </button>
  );
}
