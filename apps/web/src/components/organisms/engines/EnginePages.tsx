import { useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshCw } from "@/icons";
import { useStore, type InstanceInfo } from "@/state/store";
import { engineReady } from "./EngineLibrary";
import { disconnectedAi, useConnectedBefore } from "@/lib/ai-connected-before";
import { activeLocale, t } from "@/lib/i18n";
import { accountGroupOf } from "./EngineAccounts";
import { HiddenEngines, NONE } from "./HiddenEngines";
import { enginePageOf } from "./engine-pages";
import { TextButton } from "@/components/atoms/TextButton";
import { NavRow } from "@/components/molecules/Row";
import { Problem } from "@/components/molecules/Problem";
import { Card } from "@/components/molecules/RowGroup";
import { useSubPage } from "@/components/molecules/sub-page";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { friendlyError } from "@/lib/plain-error";
import { useOtherDevice } from "@/lib/other-device";
import { useAiAppActions } from "@/state/server-data/ai-apps";
import { AiCards, aiCardTiles } from "@/components/organisms/onboarding/AiCards";
import { connectedCards, readConnectedCache } from "@/components/organisms/onboarding/ai-connected-cache";
import type { AiTileId } from "@/components/organisms/onboarding/funnel";

function simpleStatus(instance: InstanceInfo, ready: boolean, disconnected: boolean): string {
  const email = instance.snapshot.authenticated === true ? instance.snapshot.account?.email : undefined;
  if (instance.unknownDriver) return t("settings.simple.ai.unknownDriver");
  if (ready && instance.found) return t("engines.found.status");
  if (ready) return email ? t("settings.simple.ai.connectedAs", { email }) : t("settings.simple.ai.connected");
  return t(disconnected ? "model.picker.disconnectedStatus" : "settings.simple.ai.connect");
}

type ModelsRefresh = { state: "running" } | { state: "done"; added: number } | { state: "failed"; reason: string };

function modelIds(instances: readonly InstanceInfo[]): Set<string> {
  return new Set(instances.flatMap((instance) => instance.models.options.map((option) => `${instance.instanceId}\n${option.id}`)));
}

function RefreshModels({ engines }: { engines: InstanceInfo[] }) {
  const { refreshModels } = useAiAppActions();
  const { state, dispatch } = useStore();
  const [refresh, setRefresh] = useState<ModelsRefresh | null>(null);
  const run = async () => {
    setRefresh({ state: "running" });
    const before = modelIds(state.instances);
    try {
      const { instances, failed } = await refreshModels(engines.map((engine) => engine.instanceId));
      dispatch({ type: "instances", instances });
      if (failed.length) {
        const names = engines.filter((engine) => failed.includes(engine.instanceId)).map((engine) => engine.displayName);
        setRefresh({ state: "failed", reason: t("models.refresh.failed", { names: new Intl.ListFormat(undefined, { type: "conjunction" }).format(names) }) });
        return;
      }
      setRefresh({ state: "done", added: [...modelIds(instances)].filter((id) => !before.has(id)).length });
    } catch (cause) {
      setRefresh({ state: "failed", reason: friendlyError(cause) });
    }
  };
  const running = refresh?.state === "running";
  return (
    <div className="flex min-w-0 items-center gap-2">
      {refresh?.state === "done" && (
        <span role="status" data-models-refresh-result="" className="truncate text-small text-ink-tertiary">
          {refresh.added === 0 ? t("models.refresh.upToDate") : refresh.added === 1 ? t("models.refresh.newOne") : t("models.refresh.newMany", { count: refresh.added })}
        </span>
      )}
      {refresh?.state === "failed" && <div className="min-w-0" title={refresh.reason}><Problem at="inline" className="truncate">{refresh.reason}</Problem></div>}
      <TextButton data-panel-action="refresh-models" busy={running} busyLabel={t("models.refresh.running")} disabled={!engines.length} onClick={() => void run()} className="-my-1 -me-1.5 max-w-none">
        <span className="flex items-center gap-1.5"><RefreshCw size={13} aria-hidden="true" />{t("models.refresh")}</span>
      </TextButton>
    </div>
  );
}

function useAiCardPlaces(instances: readonly InstanceInfo[]) {
  const elsewhere = useOtherDevice() !== null;
  const [cached] = useState(() => elsewhere ? new Set<AiTileId>() : readConnectedCache());
  const cards = aiCardTiles(instances);
  const { shown: connected } = connectedCards(cards, (card) => engineReady(card.instance), cached);
  const [connectedAtOpen, setConnectedAtOpen] = useState<ReadonlySet<AiTileId> | null>(null);
  if (connectedAtOpen === null && cards.length) setConnectedAtOpen(connected);
  const listed = new Set([...connected].filter((id) => (connectedAtOpen ?? connected).has(id)));
  return { cards, listed };
}

export function EnginePages({ rows, isReady, renderEngine }: {
  rows: InstanceInfo[];
  isReady: (instance: InstanceInfo) => boolean;
  renderEngine: (instance: InstanceInfo) => ReactNode;
}) {
  const { state } = useStore();
  const { at, open, back } = useSubPage();
  const connectedBefore = useConnectedBefore();
  const { cards, listed } = useAiCardPlaces(state.instances);
  const [reconnected, setReconnected] = useState<ReadonlySet<string>>(NONE);
  const shown = at?.startsWith("engine:") ? rows.find((instance) => `engine:${instance.instanceId}` === at) : undefined;
  const gone = Boolean(at?.startsWith("engine:")) && !shown;
  const backOnce = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!gone || backOnce.current === at) return;
    backOnce.current = at;
    back();
  }, [gone, at, back]);
  if (gone) return null;
  if (shown) return <div data-simple-engine={shown.instanceId} className="flex flex-col gap-5">{renderEngine(shown)}</div>;

  const sameAi = (one: InstanceInfo, other: InstanceInfo) => one === other || (accountGroupOf(one) !== null && accountGroupOf(one) === accountGroupOf(other));
  const above = rows.filter((instance) => !reconnected.has(instance.instanceId));
  const yours = above.filter((instance) => {
    const card = cards.find((one) => one.candidates.some((candidate) => sameAi(candidate, instance)));
    if (!card) return isReady(instance);
    return listed.has(card.id) && (isReady(instance) || (!engineReady(card.instance) && sameAi(card.instance, instance)));
  });
  const others = above.filter((instance) => !isReady(instance) && !cards.some((card) => sameAi(card.instance, instance)));
  const leaveOut = new Set(cards.filter((card) => listed.has(card.id) || reconnected.has(card.instance.instanceId)).map((card) => card.id));
  const openEngine = (instance: InstanceInfo) => { const { page, title } = enginePageOf(state.instances, instance); open(page, title); };
  const row = (instance: InstanceInfo, value: string) => (
    <NavRow
      key={instance.instanceId}
      data-panel-page={`engine:${instance.instanceId}`}
      leading={<InstanceProviderMark instance={instance} size={16} />}
      title={<span className="block truncate">{instance.displayName}</span>}
      value={value}
      onClick={() => open(`engine:${instance.instanceId}`, instance.displayName)}
    />
  );
  if (at === "more-engines") return <Card>{others.map((instance) => row(instance, simpleStatus(instance, false, disconnectedAi(instance, connectedBefore))))}</Card>;
  const moreTitle = t("settings.simple.ai.more");
  const someOthers = new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format([...others].sort((one, other) => Number(one.access === "api") - Number(other.access === "api")).slice(0, 3).map((instance) => instance.displayName));
  return (
    <>
      {yours.length > 0 && (
        <Card label={t("settings.simple.ai.yours")} action={<RefreshModels engines={yours.filter(isReady)} />}>
          {yours.map((instance) => row(instance, isReady(instance) ? simpleStatus(instance, true, false) : t("common.checking")))}
        </Card>
      )}
      {(cards.length > leaveOut.size || others.length > 0) && (
        <Card label={t("onboarding.meet.connectAi")} data-settings-block="connect-ai">
          {cards.length > leaveOut.size && <div className="px-(--row-x) py-(--row-y)"><AiCards tested={null} leaveOut={leaveOut} onManage={openEngine} /></div>}
          {others.length > 0 && <NavRow data-panel-page="more-engines" title={moreTitle} hint={t("settings.simple.ai.more.hint", { names: someOthers })} onClick={() => open("more-engines", moreTitle)} />}
        </Card>
      )}
      <HiddenEngines onReconnected={setReconnected} />
    </>
  );
}
