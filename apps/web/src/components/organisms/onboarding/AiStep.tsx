import { useEffect, useRef, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { RefreshCw } from "@/icons";
import { Button } from "@/components/atoms/Button";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { activeLocale, t } from "@/lib/i18n";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { AiCards, useBringBackAi } from "./AiCards";
import { ConnectAiDialog } from "./ConnectAi";
import { aiTiles, autoConnects, freeModel } from "./funnel";
import { FunnelLater, FunnelNext, StepFrame } from "./FunnelSteps";
import { TourTako } from "./TourTakos";
import type { WelcomeAiNow } from "./welcome-ai";


function useAutoConnect(instances: readonly InstanceInfo[], failed: readonly string[]) {
  const { refreshInstances } = useStore();
  const asked = useRef(new Set<string>());
  const due = autoConnects(instances, engineReady, failed).filter((instance) => !asked.current.has(instance.instanceId));
  const key = due.map((instance) => instance.instanceId).join(",");
  useEffect(() => {
    if (!key) return;
    const ids = key.split(",");
    for (const id of ids) asked.current.add(id);
    void Promise.allSettled(ids.map((id) => api(`/api/instances/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ chosen: true }), signal: AbortSignal.timeout(10_000) })))
      .then(() => Promise.resolve(refreshInstances?.()).catch(() => {}));
  }, [key, refreshInstances]);
}

export function AiStep({ tested, onNext }: { tested: WelcomeAiNow | null; onNext: () => void }) {
  const { state } = useStore();
  const [more, setMore] = useState(false);
  const bringBackAi = useBringBackAi(() => setMore(true));
  const failed = tested?.state === "failed" ? [tested.instance.instanceId] : [];
  useAutoConnect(state.instances, failed);
  const tiles = aiTiles(state.instances, engineReady);
  const connected = tiles.filter((tile) => engineReady(tile.instance) && !failed.includes(tile.instance.instanceId));
  const free = freeModel(state.instances, engineReady);
  const sub = connected.length ? t("funnel.ai.connectSubFound", { ais: list(connected) }) : t("funnel.ai.connectSub");
  const goes = connected.length > 0 || Boolean(free);
  return (
    <StepFrame art={<TourTako look="laptop" />} title={t("funnel.ai.connectTitle")} sub={sub} wide
      footer={<>
        <FunnelNext data-funnel-ai-continue="" autoFocus={goes} disabled={!goes}
          onClick={onNext}>{t("funnel.next")}</FunnelNext>
        {!connected.length && free && <p data-funnel-free-line="" className="text-center text-[13px] leading-[18px] text-ink-tertiary">{t("funnel.ai.freeUntil")}</p>}
        {!goes && <FunnelLater data-funnel-later="" onClick={onNext}>{t("funnel.ai.later")}</FunnelLater>}
      </>}>
      <AiCards tested={tested} onMore={() => setMore(true)} foundFirst
        onMissing={bringBackAi} />

      {tested?.state === "failed" && (
        <div role="alert" data-ai-silent="" className="mt-5 flex flex-col items-center gap-2 text-[13px] leading-5 text-ink">
          <p>{tested.error ?? t("onboarding.engines.noAnswer", { name: tested.instance.displayName })}</p>
          <Button size="row" icon={<RefreshCw />} onClick={tested.retry}>{t("common.checkAgain")}</Button>
        </div>
      )}
      <WindowPresence>{more && <ConnectAiDialog key="connect-ai" tested={tested} directory onClose={() => setMore(false)} />}</WindowPresence>
    </StepFrame>
  );
}

const list = (tiles: readonly { label: string }[]) => new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(tiles.map((tile) => tile.label));
