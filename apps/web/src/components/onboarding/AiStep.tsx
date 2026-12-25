// The first run's AI step, a connections screen: the grid of AIs (AiCards), where every AI already signed in on this
// computer is connected the moment the step opens (marked as the person's own, on this computer's server only; nothing
// new is sent anywhere), any other connects in place with one tap, and Continue goes on with what is connected, or on the
// free model when nothing is. More providers or an API key opens every other provider.
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, RefreshCw } from "../../icons";
import { engineReady } from "@/components/EngineLibrary";
import { activeLocale, t } from "@/lib/i18n";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { AiCards, bringBackAi } from "./AiCards";
import { ConnectAiDialog } from "./ConnectAi";
import { aiTiles, autoConnects, freeModel } from "./funnel";
import { PRIMARY, QUIET, StepFrame } from "./FunnelSteps";
import { TourTako } from "./TourTakos";
import type { WelcomeAiNow } from "./welcome-ai";


/** Marks each AI found here as the person's own, once per step, then reads the list again: from then on it counts as
 * connected everywhere (the new-bot default, Tako's first chat), exactly as if its card had been tapped. */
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
  const { state, refreshInstances } = useStore();
  const [more, setMore] = useState(false);
  const failed = tested?.state === "failed" ? [tested.instance.instanceId] : [];
  useAutoConnect(state.instances, failed);
  const tiles = aiTiles(state.instances, engineReady);
  const connected = tiles.filter((tile) => engineReady(tile.instance) && !failed.includes(tile.instance.instanceId));
  const free = freeOffer(state.instances, state.config?.freeBackupDownloading === true);
  const sub = connected.length ? t("funnel.ai.connectSubFound", { ais: list(connected) }) : t("funnel.ai.connectSub");
  const goes = connected.length > 0 || free === "ready";
  return (
    <StepFrame art={<TourTako look="laptop" />} title={t("funnel.ai.connectTitle")} sub={sub} wide
      footer={<>
        <button type="button" data-primary="" data-funnel-ai-continue="" autoFocus={goes} disabled={!goes}
          onClick={onNext} className={PRIMARY}>{t("funnel.next")}</button>
        {!connected.length && free === "ready" && <p data-funnel-free-line="" className="text-center text-[13px] leading-[18px] text-ink-tertiary">{t("funnel.ai.freeUntil")}</p>}
        {!connected.length && free === "downloading" && (
          <p role="status" data-funnel-free-line="" className="flex items-center gap-1.5 text-[13px] leading-[18px] text-ink-tertiary">
            <LoaderCircle size={13} aria-hidden="true" className="shrink-0 animate-spin motion-reduce:animate-none" />{t("funnel.ai.freeGettingReady")}
          </p>
        )}
        {!goes && !free && <button type="button" data-funnel-later="" onClick={onNext} className={QUIET}>{t("funnel.ai.later")}</button>}
      </>}>
      <AiCards tested={tested} onMore={() => setMore(true)} foundFirst
        onMissing={(id) => bringBackAi(id, refreshInstances, () => setMore(true))} />

      {tested?.state === "failed" && (
        <div role="alert" data-ai-silent="" className="mt-5 flex flex-col items-center gap-2 text-[13px] leading-5 text-ink">
          <p>{tested.error ?? t("onboarding.engines.noAnswer", { name: tested.instance.displayName })}</p>
          <button type="button" onClick={tested.retry} className="ui-button ui-button-pill ui-button-sm"><RefreshCw size={12} aria-hidden="true" />{t("common.checkAgain")}</button>
        </div>
      )}
      {more && <ConnectAiDialog tested={tested} directory onClose={() => setMore(false)} />}
    </StepFrame>
  );
}

/** Free models as a choice: "ready" to pick, "downloading" while they arrive (shown, not yet pickable), or null when
 * none is coming, so nobody picks free models only to be told to sign in somewhere. */
export function freeOffer(instances: readonly InstanceInfo[], downloading: boolean): "ready" | "downloading" | null {
  if (freeModel(instances, engineReady)) return "ready";
  return downloading ? "downloading" : null;
}

const list = (tiles: readonly { label: string }[]) => new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(tiles.map((tile) => tile.label));
