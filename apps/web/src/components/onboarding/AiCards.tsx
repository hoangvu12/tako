import { useEffect, useRef, useState } from "react";
import { Check, Server } from "../../icons";
import { EngineSetupCard } from "@/components/lazy-screens";
import { engineReady } from "@/components/EngineLibrary";
import { CursorMark, PresetProviderMark, ProviderMark } from "@/components/ProviderIcons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { plainSignIn } from "@/lib/onboarding";
import { useOtherDevice } from "@/lib/other-device";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { AI_TILES, aiName, aiTiles, tileMatches, type AiTile, type AiTileId } from "./funnel";
import { TILE } from "./FunnelSteps";
import { connectsInApp, type ConnectInstance } from "./connect-flow";
import { CONNECT_LEAVE_MS, Reveal, StageSwap } from "./ConnectMotion";
import { ConnectPanel, revealIfCovered, useConnectFlow, type ConnectFlowHandle } from "./SignInPill";
import type { WelcomeAiNow } from "./welcome-ai";
import { connectedCards, readConnectedCache, writeConnectedCache } from "./ai-connected-cache";
import { disconnectedAi, useConnectedBefore } from "@/lib/ai-connected-before";

const ready = (instance: InstanceInfo) => engineReady(instance);

function TileMark({ tile, size }: { tile: { id: AiTileId }; size: number }) {
  switch (tile.id) {
    case "chatgpt": return <ProviderMark driverKind="codex" size={size} />;
    case "claude": return <ProviderMark driverKind="claudeAgent" size={size} />;
    case "grok": return <ProviderMark driverKind="grokAgent" size={size} />;
    case "antigravity": return <ProviderMark driverKind="antigravityAgent" size={size} />;
    case "cursor": return <CursorMark size={size} />;
    case "copilot": return <ProviderMark driverKind="copilotAgent" size={size} />;
    case "openrouter": return <PresetProviderMark preset="openrouter" size={size} />;
    case "local": return <Server size={size - 4} strokeWidth={1.5} className="text-ink-secondary" />;
  }
}

const label = (tile: { id: AiTileId; label: string }) => (tile.id === "local" ? t("funnel.ai.local") : tile.label);

function MissingCard({ tile, busy, onPick }: { tile: { id: AiTileId; label: string }; busy: boolean; onPick: () => void }) {
  return (
    <div role="listitem" className="flex">
      <button type="button" data-funnel-ai={tile.id} data-missing="" disabled={busy} aria-busy={busy || undefined} onClick={onPick}
        className={cn(TILE, "relative flex h-[96px] w-full flex-col items-center justify-center gap-2 px-2 disabled:opacity-60")}>
        <span className="grid size-7 place-items-center"><TileMark tile={tile} size={26} /></span>
        <span className="max-w-full truncate text-[13px] leading-[18px] text-ink">{label(tile)}</span>
      </button>
    </div>
  );
}

export async function bringBackAi(id: AiTileId, refresh: (() => Promise<unknown>) | undefined, openMore: () => void, request: typeof api = api): Promise<void> {
  const hidden = await request<{ instances?: Array<{ instanceId: string; driverKind: string }> }>("/api/instances/hidden", { signal: AbortSignal.timeout(10_000) })
    .catch(() => ({ instances: [] as Array<{ instanceId: string; driverKind: string }> }));
  const entry = hidden.instances?.find((one) => tileMatches(id, one));
  if (!entry) { openMore(); throw new Error("not listed here"); }
  await request(`/api/instances/${encodeURIComponent(entry.instanceId)}`, { method: "PATCH", body: JSON.stringify({ hidden: false }), signal: AbortSignal.timeout(10_000) });
  await Promise.resolve(refresh?.()).catch(() => {});
}

export function setupFor(instance: InstanceInfo) {
  if (instance.access === "custom") return { intent: "inject" as const };
  return plainSignIn(instance)
    ? { intent: "cloud" as const, description: t("onboarding.engines.signInHint", { name: instance.displayName }) }
    : { intent: "cloud" as const };
}

export const inAppConnect = (instance: InstanceInfo) => connectsInApp(instance as unknown as ConnectInstance);
const inApp = inAppConnect;
export const aiCardTiles = (instances: readonly InstanceInfo[]) => aiTiles(instances, ready, inApp);

export function AiConnect({ tile, flow }: { tile: AiTile<InstanceInfo>; flow: ConnectFlowHandle }) {
  const [trouble, setTrouble] = useState(false);
  const instance = tile.instance;
  const inAppConnect = !trouble && tile.candidates.some(inApp);
  return (
    <StageSwap stage={inAppConnect ? "connect" : "setup"} className="w-full">
      {inAppConnect
        ? <ConnectPanel flow={flow} name={aiName(instance)} driverKind={instance.driverKind} onTrouble={() => setTrouble(true)} />
        : <EngineSetupCard instance={instance} {...setupFor(instance)} className="w-full rounded-2xl border-0 bg-ink/[0.035] p-4 text-start" />}
    </StageSwap>
  );
}

function AiCard({ tile, connected, arrived, picked, found = false, disconnected = false, onPick, onManage }: { tile: AiTile<InstanceInfo>; connected: boolean; arrived: boolean; picked: boolean;
  disconnected?: boolean;
  found?: boolean; onPick: () => void; onManage?: () => void }) {
  if (connected) {
    const name = t("funnel.ai.connectedName", { name: label(tile) });
    const body = <>
        <span className="grid size-7 place-items-center"><TileMark tile={tile} size={26} /></span>
        <span className="flex max-w-full flex-col items-center">
          <span className="max-w-full truncate text-[13px] leading-[18px] text-ink">{label(tile)}</span>
          <span className={cn("flex items-center gap-1 text-[12px] leading-4 text-success", arrived && "connect-label-in")}>
            <Check size={12} strokeWidth={2.5} aria-hidden="true" className="shrink-0" />{t("funnel.ai.ready")}
          </span>
        </span>
    </>;
    const look = cn("ai-connected relative flex h-[96px] flex-col items-center justify-center gap-1.5 rounded-2xl px-2", found ? "bg-success/[0.08]" : "bg-ink/[0.035]");
    return onManage
      ? <div role="listitem" className="flex">
        <button type="button" data-funnel-ai={tile.id} data-connected="" aria-label={name} onClick={onManage}
          className={cn(look, "w-full transition-colors hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus", arrived && "place-reveal")}>{body}</button>
      </div>
      : <div data-funnel-ai={tile.id} data-connected="" role="listitem" aria-label={name}
        className={cn(look, arrived && "place-reveal")}>{body}</div>;
  }
  return (
    <div role="listitem" className="flex">
      <button type="button" data-funnel-ai={tile.id} data-disconnected={disconnected ? "" : undefined} aria-pressed={picked} onClick={onPick}
        aria-label={disconnected ? t("model.picker.reconnectName", { name: label(tile) }) : undefined}
        className={cn(TILE, "relative flex h-[96px] w-full flex-col items-center justify-center gap-2 px-2", picked && "bg-ink/[0.08] hover:bg-ink/[0.08]")}>
        <span className="grid size-7 place-items-center"><TileMark tile={tile} size={26} /></span>
        <span className="flex max-w-full flex-col items-center">
          <span className="max-w-full truncate text-[13px] leading-[18px] text-ink">{label(tile)}</span>
          {disconnected && <span className="flex max-w-full items-center gap-1.5 text-[12px] leading-4 text-ink-secondary">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warning" />
            <span className="truncate">{t("model.picker.disconnectedStatus")}</span>
          </span>}
        </span>
      </button>
    </div>
  );
}

function useFocusOnConnect(connectedIds: readonly string[]) {
  const seen = useRef<Set<string> | null>(null);
  const key = connectedIds.join(",");
  useEffect(() => {
    const now = new Set(key ? key.split(",") : []);
    const before = seen.current;
    seen.current = now;
    if (before && [...now].some((id) => !before.has(id))) void window.takoDesktop?.focusWindow?.().catch(() => {});
  }, [key]);
}

function useOpenedCard(panel: { current: HTMLElement | null }, opened: AiTileId | undefined) {
  useEffect(() => {
    const element = panel.current;
    if (!opened || !element) return;
    const FIELD = "input:not([type=hidden]), textarea, select";
    const focusField = () => { const field = element.querySelector<HTMLElement>(FIELD); field?.focus({ preventScroll: true }); return !!field; };
    const watch = focusField() ? null : new MutationObserver(() => { if (focusField()) watch?.disconnect(); });
    watch?.observe(element, { childList: true, subtree: true });
    const timer = setTimeout(() => { watch?.disconnect(); revealIfCovered(element); }, CONNECT_LEAVE_MS);
    return () => { clearTimeout(timer); watch?.disconnect(); };
  }, [opened]);
}

const QUIET_LINK = "mt-3 min-h-9 rounded-full px-3 text-[13px] leading-[18px] text-ink-secondary transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none";

/** The AIs that are connected here now, by their card. */
export function connectedAiCards(instances: readonly InstanceInfo[]): AiTileId[] {
  return aiTiles(instances, ready).filter((tile) => ready(tile.instance)).map((tile) => tile.id);
}

export function AiCards({ onMore, className, onConnected, onManage, leaveOut, foundFirst = false, onMissing }: { tested: WelcomeAiNow | null; onMore?: () => void; className?: string;
  onConnected?: (tile: AiTileId) => void;
  onManage?: (instance: InstanceInfo) => void;
  leaveOut?: ReadonlySet<AiTileId>;
  foundFirst?: boolean;
  onMissing?: (tile: AiTileId) => Promise<void> }) {
  const { state, refreshInstances } = useStore();
  const [picked, setPicked] = useState<AiTileId | null>(null);
  const connectedBefore = useConnectedBefore();
  const flow = useConnectFlow();
  const tiles = aiCardTiles(state.instances);
  const elsewhere = useOtherDevice() !== null;
  const [cached] = useState(() => (elsewhere ? new Set<AiTileId>() : readConnectedCache()));
  const { shown, next } = connectedCards(tiles, (tile) => ready(tile.instance), cached);
  const nextKey = [...next].sort().join(",");
  useEffect(() => { if (!elsewhere) writeConnectedCache(new Set(nextKey ? nextKey.split(",") as AiTileId[] : [])); }, [nextKey, elsewhere]);
  useEffect(() => { void Promise.resolve(refreshInstances?.({ cached: true })).catch(() => {}); }, [refreshInstances]);
  useEffect(() => { void EngineSetupCard.preload().catch(() => {}); }, []);
  const [firstShown] = useState(() => new Set(shown));
  const ordered = foundFirst ? [...tiles.filter((tile) => firstShown.has(tile.id)), ...tiles.filter((tile) => !firstShown.has(tile.id))] : tiles;
  const [restoring, setRestoring] = useState<AiTileId | null>(null);
  const missing = onMissing ? AI_TILES.filter((tile) => !tiles.some((shown) => shown.id === tile.id)) : [];
  const rank = (id: AiTileId) => AI_TILES.findIndex((tile) => tile.id === id);
  const lead = ordered.filter((tile) => foundFirst && firstShown.has(tile.id));
  const cards: Array<AiTile<InstanceInfo> | { id: AiTileId; label: string }> = [...lead,
    ...[...ordered.filter((tile) => !lead.includes(tile)), ...missing].sort((x, y) => rank(x.id) - rank(y.id))].filter((card) => !leaveOut?.has(card.id));
  const [wanted, setWanted] = useState<AiTileId | null>(null);
  useEffect(() => {
    const tile = wanted ? tiles.find((one) => one.id === wanted) : undefined;
    if (!tile) return;
    setWanted(null);
    if (!ready(tile.instance)) pick(tile);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, tiles.map((tile) => tile.id).join(",")]);
  const restore = (id: AiTileId) => {
    if (!onMissing || restoring) return;
    setRestoring(id);
    void onMissing(id).then(() => setWanted(id), () => {}).finally(() => setRestoring(null));
  };
  const pick = (tile: AiTile<InstanceInfo>) => {
    flow.cancel();
    if (picked === tile.id) return setPicked(null);
    setPicked(tile.id);
    if (tile.candidates.some(inApp)) flow.start({ tile: tile.id, candidates: tile.candidates.map((candidate) => candidate.instanceId) });
  };
  const chosen = tiles.find((tile) => tile.id === picked && !shown.has(tile.id));
  const connectPanel = useRef<HTMLDivElement>(null);
  useOpenedCard(connectPanel, chosen?.id);
  useFocusOnConnect(tiles.filter((tile) => ready(tile.instance)).map((tile) => tile.id));
  const told = useRef(false);
  const pickedReady = Boolean(picked && tiles.some((tile) => tile.id === picked && ready(tile.instance)));
  const settled = flow.state.stage === "connected" || flow.state.stage === "idle" || flow.state.stage === "failed";
  useEffect(() => {
    if (told.current || !picked || !settled || !(pickedReady || flow.state.stage === "connected")) return;
    told.current = true;
    onConnected?.(picked);
  }, [picked, pickedReady, settled, flow.state.stage]);

  const signingIn = chosen !== undefined && flow.state.stage !== "idle" && flow.state.stage !== "failed";
  return (
    <div data-ai-cards="" className={cn("@container flex w-full flex-col items-center", className)}>
      <div role="list" aria-label={t("funnel.ai.title")} className="grid w-full grid-cols-2 gap-2.5 @min-[400px]:grid-cols-4">
        {cards.map((tile) => "instance" in tile ? (
          <AiCard key={tile.id} tile={tile} connected={shown.has(tile.id)} arrived={!firstShown.has(tile.id)} picked={picked === tile.id}
            found={foundFirst && firstShown.has(tile.id)}
            disconnected={!shown.has(tile.id) && tile.candidates.some((one) => disconnectedAi(one, connectedBefore))}
            onPick={() => pick(tile)}
            onManage={onManage && (() => onManage(tile.instance))} />
        ) : <MissingCard key={tile.id} tile={tile} busy={restoring === tile.id} onPick={() => restore(tile.id)} />)}
      </div>
      <Reveal className="pt-5">
        {chosen && (
          <StageSwap stage={chosen.id}>
            <div ref={connectPanel} data-funnel-ai-connect={chosen.id} className="flex w-full flex-col items-center">
              <AiConnect key={chosen.id} tile={chosen} flow={{ ...flow, cancel: () => { flow.cancel(); setPicked(null); } }} />
            </div>
          </StageSwap>
        )}
      </Reveal>
      {chosen && onManage && !signingIn && <button type="button" data-ai-details="" onClick={() => onManage(chosen.instance)} className={QUIET_LINK}>{t("engines.library.advanced")}</button>}
      {onMore && !signingIn && (
        <button type="button" data-ai-more="" onClick={onMore}
          className={QUIET_LINK}>
          {t("connectAi.more")}
        </button>
      )}
    </div>
  );
}
