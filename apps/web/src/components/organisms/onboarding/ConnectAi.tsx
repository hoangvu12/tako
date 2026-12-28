import { ModalLayer } from "@/components/molecules/ModalLayer";
import { OffReason, StaysOff } from "@/components/organisms/app-frame/OfflineDevice";
import "@/styles/settings.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { TakoPicture } from "@/components/molecules/TakoPicture";
import { ArrowLeft, Check, LoaderCircle, RefreshCw, X } from "@/icons";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { ModelDirectory } from "@/components/organisms/engines/ModelDirectory";
import { cn } from "@/lib/cn";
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
        <p role="status" data-ai-connected className="flex items-center gap-2 text-[14px] text-success">
          <Check size={15} strokeWidth={2.5} aria-hidden="true" />
          {t(tested?.state === "passed" ? "onboarding.engines.answered" : "onboarding.engines.connected", { name: connected.displayName })}
        </p>
      ) : tested?.state === "testing" ? (
        <p role="status" data-ai-checking className="flex items-center gap-2 text-[14px] text-ink-secondary">
          <LoaderCircle size={15} aria-hidden="true" className="shrink-0 animate-spin" />
          {t("onboarding.engines.checkingAnswer", { name: tested.instance.displayName })}
        </p>
      ) : (
        <>
          {tested?.state === "failed" && (
            <div role="alert" data-ai-silent className="mb-3 w-full text-left text-[13px] leading-5 text-ink">
              <p data-ai-reason>{tested.error ?? t("onboarding.engines.noAnswer", { name: tested.instance.displayName })}</p>
              {tested.error && <p className="mt-1 text-ink-secondary">{t("onboarding.engines.orAnother")}</p>}
              <button
                type="button"
                onClick={tested.retry}
                className="ui-button ui-button-pill ui-button-sm mt-2"
              >
                <RefreshCw size={12} aria-hidden="true" />
                {t("common.checkAgain")}
              </button>
            </div>
          )}
          {!tested && backup && (
            <p data-ai-backup className="mb-3 text-[13px] text-ink-secondary">
              {t("onboarding.engines.freeBackup", { name: backup.displayName })}
            </p>
          )}
          {!tested && !backup && !failed && state.instances.length === 0 && (
            <p className="mb-3 text-[13px] text-ink-secondary" aria-live="polite">{t("common.checking")}</p>
          )}
        </>
      )}
      {failed && <p role="alert" className="mt-2 text-[13px] text-danger">{t("onboarding.engines.error")}</p>}

      <AiCards tested={tested} onMore={onMore} onConnected={onConnected} opened={opened} className={connected || tested ? "mt-4" : undefined}
        onMissing={bringBackAi} />

      {failed && <button
        type="button"
        onClick={() => void refresh()}
        disabled={checking}
        className="mx-auto mt-1 flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[12px] text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
      >
        <RefreshCw size={12} aria-hidden="true" className={checking ? "animate-spin motion-reduce:animate-none" : ""} />
        {checking ? t("common.checking") : t("common.checkAgain")}
      </button>}
    </div>
  );
}

export const DIALOG_LEAVE_MS = 120;

export function ConnectAiDialog({ tested, directory = false, onClose, start, opened, onConnected }: { tested: WelcomeAiNow | null; directory?: boolean;
  onClose: () => void; start?: AiTileId; opened?: AiTileId; onConnected?: (tile: AiTileId) => void }) {
  const device = useOtherDevice();
  const [more, setMore] = useState(directory);
  const box = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const close = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(onClose, DIALOG_LEAVE_MS);
  };
  useEffect(() => {
    const card = start ? box.current?.querySelector<HTMLElement>(`button[data-funnel-ai="${start}"]`) : null;
    (card ?? box.current)?.focus({ preventScroll: true });
  }, []);
  return (
    <ModalLayer><div
      data-settings-sheet
      className="settings-scrim"
      data-leaving={leaving ? "" : undefined}
      inert={leaving || undefined}
    >
      <div aria-hidden="true" className="settings-backdrop" style={{ opacity: leaving ? 0 : 1, transition: `opacity ${DIALOG_LEAVE_MS}ms ease-out` }} />
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-ai-title"
        data-connect-ai=""
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          close();
        }}
        className={cn(leaving && "animate-pop-out", "settings-dialog text-left")}
      >
        <button type="button" onClick={close} aria-label={t("common.close")} title={t("common.close")} className="settings-close">
          <X size={14} />
        </button>
        <div className="settings-pane-header" style={{ flexWrap: "nowrap", justifyContent: "flex-start", paddingInlineStart: more ? 14 : 24 }}>
          {more && (
            <button type="button" data-connect-ai-back="" onClick={() => setMore(false)} aria-label={t("common.back")} title={t("common.back")}
              className="ui-icon-button">
              <ArrowLeft size={16} />
            </button>
          )}
          <h2 id="connect-ai-title" className="settings-pane-title min-w-0 truncate">
            {more ? t("connectAi.more") : device ? t("connectAi.onDevice", { device: device.name }) : t("onboarding.meet.connectAi")}
          </h2>
        </div>
        <div className="settings-scroll p-4 pt-2">
          <OffReason />
          <StaysOff><StageSwap stage={more ? "directory" : "grid"}>
            {more
              ? <div data-connect-ai-directory=""><ModelDirectory /></div>
              : <>
                  <div className="mb-4 flex justify-center"><TakoPicture look="laptop" state="working" /></div>
                  <ConnectAi tested={tested} onMore={device ? undefined : () => setMore(true)} onConnected={onConnected} opened={opened} />
                  {device && <p className="mt-3 text-center text-[13px] leading-[18px] text-ink-secondary">{t("connectAi.restThere", { device: device.name })}</p>}
                </>}
          </StageSwap></StaysOff>
        </div>
      </div>
    </div></ModalLayer>
  );
}
