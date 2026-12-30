import { useEffect, useRef, useState } from "react";
import { Check, Server } from "@/icons";
import { Pressable } from "@/components/atoms/Pressable";
import { Button } from "@/components/atoms/Button";
import { EngineSetupCard } from "@/components/organisms/app-frame/lazy-screens";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { CursorMark, PresetProviderMark, ProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { plainSignIn } from "@/lib/onboarding";
import { useOtherDevice } from "@/lib/other-device";
import { friendlyError } from "@/lib/plain-error";
import { useBringBackHidden } from "@/state/server-data/ai-apps";
import { useStore, type InstanceInfo } from "@/state/store";
import { AI_TILES, aiName, aiTiles, tileMatches, type AiTile, type AiTileId } from "./funnel";
import { connectsInApp, type ConnectInstance, type ConnectState } from "./connect-stages";
import { CONNECT_LEAVE_MS, Reveal, StageSwap } from "@/components/molecules/ConnectMotion";
import { ConnectPanel, revealIfCovered, useConnectFlow, type ConnectFlowHandle } from "@/components/organisms/engines/SignInPill";
import type { WelcomeAiNow } from "./welcome-ai";
import { connectedCards, readConnectedCache, writeConnectedCache } from "./ai-connected-cache";
import { disconnectedAi, useConnectedBefore } from "@/lib/ai-connected-before";
import { Problem } from "@/components/molecules/Problem";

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
      <Pressable data-funnel-ai={tile.id} data-missing="" busy={busy} onClick={onPick} className={cn(TILE, "data-busy:opacity-60")}>
        <span className="grid size-7 place-items-center"><TileMark tile={tile} size={26} /></span>
        <span className="max-w-full truncate text-label text-ink">{label(tile)}</span>
      </Pressable>
    </div>
  );
}

export function useBringBackAi(openMore: () => void): (id: AiTileId) => Promise<boolean> {
  const { refreshInstances } = useStore();
  const bringBackHidden = useBringBackHidden();
  return async (id) => {
    if (!await bringBackHidden((hidden) => tileMatches(id, hidden))) { openMore(); return false; }
    await refreshInstances().catch(() => {});
    return true;
  };
}

export function setupFor(instance: InstanceInfo) {
  if (instance.access === "custom") return { intent: "inject" as const };
  return plainSignIn(instance)
    ? { intent: "cloud" as const, description: t("onboarding.engines.signInHint", { name: instance.displayName }) }
    : { intent: "cloud" as const };
}

export const inAppConnect = (instance: InstanceInfo) => connectsInApp(instance as unknown as ConnectInstance);
export const aiCardTiles = (instances: readonly InstanceInfo[]) => aiTiles(instances, engineReady, inAppConnect);

export function AiConnect({ tile, flow }: { tile: AiTile<InstanceInfo>; flow: ConnectFlowHandle }) {
  const [trouble, setTrouble] = useState(false);
  const instance = tile.instance;
  const connectsHere = !trouble && tile.candidates.some(inAppConnect);
  return (
    <StageSwap stage={connectsHere ? "connect" : "setup"} className="w-full">
      {connectsHere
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
          <span className="max-w-full truncate text-label text-ink">{label(tile)}</span>
          <span className={cn("flex items-center gap-1 text-small text-success", arrived && "connect-label-in")}>
            <Check size={12} strokeWidth={2.5} aria-hidden="true" className="shrink-0" />{t("funnel.ai.ready")}
          </span>
        </span>
    </>;
    const look = cn("ai-connected relative flex h-[96px] flex-col items-center justify-center gap-1.5 rounded-2xl px-2", found ? "bg-success/[0.08]" : "bg-ink/[0.035]");
    return onManage
      ? <div role="listitem" className="flex">
        <Pressable data-funnel-ai={tile.id} data-connected="" aria-label={name} onClick={onManage} className={cn(look, "w-full transition-colors ready:hover:bg-ink/[0.06]", arrived && "place-reveal")}>{body}</Pressable>
      </div>
      : <div data-funnel-ai={tile.id} data-connected="" role="listitem" aria-label={name}
        className={cn(look, arrived && "place-reveal")}>{body}</div>;
  }
  return (
    <div role="listitem" className="flex">
      <Pressable data-funnel-ai={tile.id} data-disconnected={disconnected ? "" : undefined} aria-pressed={picked} onClick={onPick}
        aria-label={disconnected ? t("model.picker.reconnectName", { name: label(tile) }) : undefined} className={cn(TILE, picked && "bg-ink/[0.08] ready:hover:bg-ink/[0.08]")}>
        <span className="grid size-7 place-items-center"><TileMark tile={tile} size={26} /></span>
        <span className="flex max-w-full flex-col items-center">
          <span className="max-w-full truncate text-label text-ink">{label(tile)}</span>
          {disconnected && <span className="flex max-w-full items-center gap-1.5 text-small text-ink-secondary">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warning" />
            <span className="truncate">{t("model.picker.disconnectedStatus")}</span>
          </span>}
        </span>
      </Pressable>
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

function useOpenedCard(panel: { current: HTMLElement | null }, opened: AiTileId | undefined, stage: ConnectState["stage"]) {
  useEffect(() => {
    const element = panel.current;
    if (!opened || !element) return;
    const FIELD = "input:not([type=hidden]), textarea, select";
    const focusField = () => { const field = element.querySelector<HTMLElement>(FIELD); field?.focus({ preventScroll: true }); return !!field; };
    const watch = focusField() ? null : new MutationObserver(() => { if (focusField()) watch?.disconnect(); });
    watch?.observe(element, { childList: true, subtree: true });
    const timer = setTimeout(() => watch?.disconnect(), CONNECT_LEAVE_MS);
    return () => { clearTimeout(timer); watch?.disconnect(); };
  }, [opened]);
  useEffect(() => {
    if (!opened) return;
    const timer = setTimeout(() => revealIfCovered(panel.current), CONNECT_LEAVE_MS);
    return () => clearTimeout(timer);
  }, [opened, stage]);
}

const TILE = "relative flex h-[96px] w-full flex-col items-center justify-center gap-2 px-2 rounded-2xl bg-ink/[0.035] transition-[background-color,transform] duration-150 ease-[ease] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 ready:hover:bg-ink/[0.06] off:opacity-60";

export function AiCards({ onMore, className, onConnected, onManage, leaveOut, foundFirst = false, onMissing, opened }: { tested: WelcomeAiNow | null; onMore?: () => void; className?: string;
  opened?: AiTileId;
  onConnected?: (tile: AiTileId) => void;
  onManage?: (instance: InstanceInfo) => void;
  leaveOut?: ReadonlySet<AiTileId>;
  foundFirst?: boolean;
  onMissing?: (tile: AiTileId) => Promise<boolean> }) {
  const { state } = useStore();
  const [picked, setPicked] = useState<AiTileId | null>(null);
  const connectedBefore = useConnectedBefore();
  const flow = useConnectFlow();
  const tiles = aiCardTiles(state.instances);
  const elsewhere = useOtherDevice() !== null;
  const [cached] = useState(() => (elsewhere ? new Set<AiTileId>() : readConnectedCache()));
  const { shown, next } = connectedCards(tiles, (tile) => engineReady(tile.instance), cached);
  const nextKey = [...next].sort().join(",");
  useEffect(() => { if (!elsewhere) writeConnectedCache(new Set(nextKey ? nextKey.split(",") as AiTileId[] : [])); }, [nextKey, elsewhere]);
  useEffect(() => { void EngineSetupCard.preload().catch(() => {}); }, []);
  const [firstShown] = useState(() => new Set(shown));
  const ordered = foundFirst ? [...tiles.filter((tile) => firstShown.has(tile.id)), ...tiles.filter((tile) => !firstShown.has(tile.id))] : tiles;
  const [restoring, setRestoring] = useState<AiTileId | null>(null);
  const missing = onMissing ? AI_TILES.filter((tile) => !tiles.some((shown) => shown.id === tile.id)) : [];
  const rank = (id: AiTileId) => AI_TILES.findIndex((tile) => tile.id === id);
  const lead = ordered.filter((tile) => foundFirst && firstShown.has(tile.id));
  const cards: Array<AiTile<InstanceInfo> | { id: AiTileId; label: string }> = [...lead,
    ...[...ordered.filter((tile) => !lead.includes(tile)), ...missing].sort((x, y) => rank(x.id) - rank(y.id))].filter((card) => !leaveOut?.has(card.id));
  const [wanted, setWanted] = useState<AiTileId | null>(opened ?? null);
  useEffect(() => {
    const tile = wanted ? tiles.find((one) => one.id === wanted) : undefined;
    if (!tile) return;
    setWanted(null);
    if (!engineReady(tile.instance)) pick(tile);
  }, [wanted, tiles.map((tile) => tile.id).join(",")]);
  const [restoreProblem, setRestoreProblem] = useState<string | null>(null);
  const restore = (id: AiTileId) => {
    if (!onMissing || restoring) return;
    setRestoring(id);
    setRestoreProblem(null);
    void onMissing(id).then((back) => { if (back) setWanted(id); }, (cause: unknown) => setRestoreProblem(friendlyError(cause))).finally(() => setRestoring(null));
  };
  const closePicked = async () => {
    const isOver = await flow.giveUp();
    if (isOver) setPicked((now) => (now === picked ? null : now));
    return isOver;
  };
  const pick = (tile: AiTile<InstanceInfo>) => {
    if (picked === tile.id) return void closePicked();
    flow.cancel();
    setPicked(tile.id);
    if (tile.candidates.some(inAppConnect)) flow.start({ tile: tile.id, candidates: tile.candidates.map((candidate) => candidate.instanceId) });
  };
  const chosen = tiles.find((tile) => tile.id === picked && !shown.has(tile.id));
  const connectPanel = useRef<HTMLDivElement>(null);
  useOpenedCard(connectPanel, chosen?.id, flow.state.stage);
  useFocusOnConnect(tiles.filter((tile) => engineReady(tile.instance)).map((tile) => tile.id));
  const told = useRef(false);
  const pickedReady = Boolean(picked && tiles.some((tile) => tile.id === picked && engineReady(tile.instance)));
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
      <Problem at="inline" className="pt-3 text-center">{restoreProblem}</Problem>
      <Reveal className="pt-5">
        {chosen && (
          <StageSwap stage={chosen.id}>
            <div ref={connectPanel} data-funnel-ai-connect={chosen.id} className="flex w-full flex-col items-center">
              <AiConnect key={chosen.id} tile={chosen} flow={{ ...flow, giveUp: closePicked }} />
            </div>
          </StageSwap>
        )}
      </Reveal>
      {chosen && onManage && !signingIn && <Button look="quiet" data-ai-details="" onClick={() => onManage(chosen.instance)} className="mt-3">{t("engines.library.advanced")}</Button>}
      {onMore && !signingIn && (
        <Button look="quiet" data-ai-more="" onClick={onMore} className="mt-3">
          {t("connectAi.more")}
        </Button>
      )}
    </div>
  );
}
