import { useEffect, useState, type ReactNode } from "react";

import { openExternalLink } from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

import type { AppUpdateBridge, AppUpdateState } from "../../electron/app-update.mjs";
import { Art } from "./ui/Art";
import { UpdatedDialog } from "./UpdatedDialog";
import { RELEASES_PAGE } from "../../shared/release-notes";

/** this app's own updater, wherever main gives this page one (electron/preload.cjs) */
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

/**
 * The sidebar's one spot above the account row, while this computer's app has an update. A mac that installs or a Windows
 * install or Linux AppImage that installs its own (electron/app-update.mjs) downloads it on a press and restarts into it once
 * ready; one that can't says what to do (move to Applications, or download from the releases page), and a .deb downloads its installer.
 */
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

const FOCUS = "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const PRESS = "transition-[background-color,transform] duration-150 ease-[ease] active:scale-[0.98] motion-reduce:active:scale-100";
const BLUE = "bg-accent text-accent-ink hover:bg-[color-mix(in_srgb,var(--color-accent)_90%,black)] disabled:cursor-progress";

function spotWords(spot: Exclude<SpotState, { kind: "idle" }>): { title: string; end: ReactNode; hint?: string } {
  if (spot.kind === "restart") return { title: t("appUpdate.restart"), end: spot.version, hint: t("appUpdate.title", { version: spot.version }) };
  if (spot.kind === "checking") return { title: t("appUpdate.checking"), end: null };
  if (spot.kind === "downloading") return { title: t("appUpdate.downloadingShort"), end: spot.percent === null ? spot.version : t("appUpdate.percent", { percent: spot.percent }) };
  if (spot.kind === "retrying") return { title: t("appUpdate.retrying"), end: spot.percent === null ? spot.version : t("appUpdate.percent", { percent: spot.percent }), hint: t("appUpdate.retryingHint") };
  if (spot.kind === "failed") return { title: t("appUpdate.failed"), end: spot.version, hint: t("appUpdate.failedHint", { version: spot.version }) };
  if (spot.kind === "move") return { title: t("appUpdate.move"), end: spot.version, hint: t("appUpdate.moveHint", { app: productName() }) };
  if (spot.kind === "manual") return { title: t("appUpdate.manual", { version: spot.version }), end: null, hint: t("appUpdate.manualHint", { version: spot.version }) };
  return { title: t("appUpdate.available", { version: spot.version }), end: null };
}

const CARD = cn("flex h-9 w-full items-center gap-2.5 rounded-full ps-[15px] pe-3.5 text-start", PRESS, FOCUS);

/** The update as a one-line card, so the spot only changes state. */
export function SidebarSpot({ className, bridge }: { className?: string; bridge?: AppUpdateBridge }) {
  return <SpotView className={className} state={useSidebarSpot(bridge ?? ownBridge())} />;
}

export function SpotView({ className, state }: { className?: string; state: ReturnType<typeof useSidebarSpot> }) {
  const { spot, act, updated, seen } = state;
  const line = state.bridge ? <UpdatedDialog updated={updated} seen={seen} /> : null;
  if (spot.kind === "idle") return line;
  return (
    <div className={className}>
      {line}
      <UpdateCard spot={spot} act={act} className={CARD} />
    </div>
  );
}

function UpdateCard({ spot, act, className }: { spot: Exclude<SpotState, { kind: "idle" }>; act: () => void; className: string }) {
  const { title, end, hint } = spotWords(spot);
  const busy = spot.kind === "downloading" || spot.kind === "retrying" || spot.kind === "checking" || (spot.kind === "restart" && spot.restarting);
  return (
    <button
      type="button"
      data-sidebar-spot="update"
      data-app-update={spot.version ?? undefined}
      data-app-update-state={spot.kind}
      title={hint}
      aria-busy={busy || undefined}
      disabled={spot.kind === "restart" && spot.restarting}
      onClick={act}
      className={cn(className, "@container relative isolate overflow-hidden", BLUE)}
    >
      {(spot.kind === "downloading" || spot.kind === "retrying") && spot.percent !== null && (
        <span aria-hidden="true" data-app-update-progress="" className="absolute inset-0 -z-10 origin-left bg-[color-mix(in_srgb,var(--color-accent)_80%,black)] transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `scaleX(${spot.percent / 100})` }} />
      )}
      <Art name="parcel" className="h-5 w-5 shrink-0 object-contain" />
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5">{title}</span>
      {end !== null && <span className="hidden shrink-0 text-[12px] tabular-nums leading-4 text-accent-ink/75 @min-[13.5rem]:inline">{end}</span>}
    </button>
  );
}

/** The collapsed sidebar's form of the same spot: one round button over the account's. */
export function RailSpot({ bridge }: { bridge?: AppUpdateBridge }) {
  const { spot, act } = useSidebarSpot(bridge ?? ownBridge());
  if (spot.kind === "idle") return null;
  const label = spotWords(spot).title;
  return (
    <button
      type="button"
      data-sidebar-spot="update"
      data-art-hover=""
      aria-label={spot.version ? `${label}, ${spot.version}` : label}
      title={label}
      aria-busy={spot.kind === "downloading" || spot.kind === "retrying" || spot.kind === "checking" || undefined}
      onClick={act}
      className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", PRESS, FOCUS, BLUE)}
    >
      <Art name="parcel" className="h-[18px] object-contain" />
    </button>
  );
}
