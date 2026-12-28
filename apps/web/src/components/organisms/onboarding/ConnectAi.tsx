import { useCallback, useEffect, useRef, useState } from "react";
import { TakoPicture } from "@/components/molecules/TakoPicture";
import { ArrowLeft, Check, LoaderCircle, RefreshCw } from "@/icons";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { Dialog } from "@/components/molecules/Dialog";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { ModelDirectory } from "@/components/organisms/engines/ModelDirectory";
import { t } from "@/lib/i18n";
import { useModelCompanies } from "@/state/server-data/model-companies";
import { aiWorks } from "@/lib/onboarding";
import { useOtherDevice } from "@/lib/other-device";
import { useStore } from "@/state/store";
import { freeFallback } from "../../../../../../packages/shared/ai-ranking";
import { AiCards, useBringBackAi } from "./AiCards";
import { StageSwap } from "@/components/molecules/ConnectMotion";
import type { WelcomeAiNow } from "./welcome-ai";
import type { AiTileId } from "./funnel";
import { Problem } from "@/components/molecules/Problem";

const ANSWER_WITHIN_MS = 10_000;
const answeredSoon = (asking: Promise<void>): Promise<void> => new Promise((done, fail) => {
  const late = setTimeout(() => fail(new Error("no answer in time")), ANSWER_WITHIN_MS);
  void asking.then(done, fail).finally(() => clearTimeout(late));
});

export function ConnectAi({ tested, onMore, onConnected, opened }: { tested: WelcomeAiNow | null; onMore?: () => void;
  onConnected?: (tile: AiTileId) => void; opened?: AiTileId }) {
  const { state, refreshInstances } = useStore();
  const bringBackAi = useBringBackAi(() => onMore?.());
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const latestRequest = useRef(0);
  useModelCompanies(Boolean(onMore));

  const refresh = useCallback(async (fresh = true) => {
    const request = ++latestRequest.current;
    setChecking(true);
    try {
      await answeredSoon(refreshInstances({ cached: !fresh, reportErrors: true }));
      if (request === latestRequest.current) setFailed(false);
    } catch {
      if (request === latestRequest.current) setFailed(true);
    } finally {
      if (request === latestRequest.current) setChecking(false);
    }
  }, [refreshInstances]);

  const knowsNone = state.instances.length === 0;
  useEffect(() => {
    if (knowsNone) void refresh(false);
    else setFailed(false);
    return () => {
      latestRequest.current++;
    };
  }, [knowsNone, refresh]);

  const connected = tested && aiWorks(tested) ? tested.instance : undefined;
  const ownAi = state.instances.some((instance) => engineReady(instance) && !freeFallback(instance));
  const backup = ownAi ? undefined : state.instances.find((instance) => engineReady(instance) && freeFallback(instance));

  return (
    <div className="flex w-full flex-col">
      {connected ? (
        <p role="status" data-ai-connected className="flex items-center gap-2 text-body text-success">
          <Check size={15} strokeWidth={2.5} aria-hidden="true" />
          {t(tested?.state === "passed" ? "onboarding.engines.answered" : "onboarding.engines.connected", { name: connected.displayName })}
        </p>
      ) : tested?.state === "testing" ? (
        <p role="status" data-ai-checking className="flex items-center gap-2 text-body text-ink-secondary">
          <LoaderCircle size={15} aria-hidden="true" className="shrink-0 animate-spin" />
          {t("onboarding.engines.checkingAnswer", { name: tested.instance.displayName })}
        </p>
      ) : (
        <>
          {tested?.state === "failed" && (
            <div role="alert" data-ai-silent className="mb-3 w-full text-left text-label leading-5 text-ink">
              <p data-ai-reason>{tested.error ?? t("onboarding.engines.noAnswer", { name: tested.instance.displayName })}</p>
              {tested.error && <p className="mt-1 text-ink-secondary">{t("onboarding.engines.orAnother")}</p>}
              <Button size="row" icon={<RefreshCw />}
                onClick={tested.retry} className="mt-2">
                {t("common.checkAgain")}
              </Button>
            </div>
          )}
          {!tested && backup && (
            <p data-ai-backup className="mb-3 text-label text-ink-secondary">
              {t("onboarding.engines.freeBackup", { name: backup.displayName })}
            </p>
          )}
          {!tested && !backup && !failed && state.instances.length === 0 && (
            <p className="mb-3 text-label text-ink-secondary" aria-live="polite">{t("common.checking")}</p>
          )}
        </>
      )}
      {failed && <Problem at="inline" className="mt-2">{t("onboarding.engines.error")}</Problem>}

      <AiCards tested={tested} onMore={onMore} onConnected={onConnected} opened={opened} className={connected || tested ? "mt-4" : undefined}
        onMissing={bringBackAi} />

      {failed && <Button look="quiet" icon={<RefreshCw />} busy={checking} busyLabel={t("common.checking")}
        onClick={() => void refresh()} className="mx-auto mt-1">
        {t("common.checkAgain")}
      </Button>}
    </div>
  );
}

export function ConnectAiDialog({ tested, directory = false, onClose, start, opened, onConnected }: { tested: WelcomeAiNow | null; directory?: boolean;
  onClose: () => void; start?: AiTileId; opened?: AiTileId; onConnected?: (tile: AiTileId) => void }) {
  const device = useOtherDevice();
  const [more, setMore] = useState(directory);
  return (
    <Dialog
      data-connect-ai=""
      size="list"
      closeOnOutsidePress={false}
      initialFocus={() => start && document.querySelector<HTMLElement>(`[data-connect-ai] button[data-funnel-ai="${start}"]`)}
      title={more ? t("connectAi.more") : device ? t("connectAi.onDevice", { device: device.name }) : t("onboarding.meet.connectAi")}
      leading={more && <IconButton data-connect-ai-back="" label={t("common.back")} onClick={() => setMore(false)}><ArrowLeft size={16} /></IconButton>}
      onClose={onClose}
    >
      <StageSwap stage={more ? "directory" : "grid"}>
        {more
          ? <div data-connect-ai-directory=""><ModelDirectory /></div>
          : <>
              <div className="mb-4 flex justify-center"><TakoPicture look="laptop" state="working" /></div>
              <ConnectAi tested={tested} onMore={device ? undefined : () => setMore(true)} onConnected={onConnected} opened={opened} />
              {device && <p className="mt-3 text-center text-label text-ink-secondary">{t("connectAi.restThere", { device: device.name })}</p>}
            </>}
      </StageSwap>
    </Dialog>
  );
}
