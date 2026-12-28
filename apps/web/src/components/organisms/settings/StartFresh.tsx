import { useEffect, useRef, useState } from "react";

import type { StartFreshStep, StartFreshView } from "../../../../../desktop/start-fresh.mjs";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { Icon } from "@/components/atoms/icons/Icon";
import { Button } from "@/components/atoms/Button";
import { Spinner } from "@/components/atoms/Spinner";
import { TextField } from "@/components/atoms/TextField";
import { ModalLayer } from "@/components/molecules/ModalLayer";
import { useDialogKeys } from "@/components/molecules/GrokDialog";
import { SIMPLE_CARD } from "@/components/molecules/SettingsPrimitives";
import { compactBackdropStyle, compactSheetStyle } from "@/components/molecules/compact-settings-sheet";
import "@/styles/settings.css";

const HINT = "m-0 px-2.5 text-[13px] leading-[18px] tracking-[0.015em] text-ink-secondary";

export const START_FRESH_PHRASE = "start fresh";
export const startFreshTyped = (typed: string) => typed.trim().toLowerCase() === START_FRESH_PHRASE;

type Bridge = NonNullable<NonNullable<Window["takoDesktop"]>["startFresh"]>;
const bridge = (): Bridge | null => window.takoDesktop?.startFresh ?? null;

const OPEN_EVENT = "tako:start-fresh";
export const openStartFresh = () => window.dispatchEvent(new Event(OPEN_EVENT));

export function StartFreshHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);
  const startFresh = bridge();
  if (!open || !startFresh) return null;
  return <StartFreshDialog bridge={startFresh} onClose={() => setOpen(false)} />;
}

function stepTitle(step: StartFreshStep) {
  if (step.kind === "ai") return t("startFresh.step.ai");
  return t("startFresh.step.local");
}

function stepHint(step: StartFreshStep) {
  if (step.status === "failed") return step.error ?? t("startFresh.status.failed");
  if (step.kind === "local") return t("startFresh.step.localHint");
  return null;
}

function StepMark({ status }: { status: StartFreshStep["status"] }) {
  const label = t(`startFresh.status.${status}`);
  if (status === "running") return <span className="flex shrink-0 text-ink/68"><Spinner size="icon" label={label} /></span>;
  if (status === "done") return <span role="img" aria-label={label} className="flex shrink-0 text-ink/68"><Icon name="check" size={16} /></span>;
  if (status === "failed") return <span role="img" aria-label={label} className="flex shrink-0 text-danger"><Icon name="exclamation-circle" size={16} /></span>;
  return <span role="img" aria-label={label} className="m-[4px] size-2 shrink-0 rounded-full bg-ink/20" />;
}

function Steps({ steps }: { steps: StartFreshStep[] }) {
  return (
    <ul className={cn(SIMPLE_CARD, "m-0 list-none")} aria-live="polite">
      {steps.map((step) => {
        const hint = stepHint(step);
        return (
          <li key={step.id} data-start-fresh-step={step.id} data-status={step.status} className="flex items-start gap-2.5 rounded-lg px-2 py-1.5">
            <span className="mt-px flex"><StepMark status={step.status} /></span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] leading-[18px] tracking-[0.015em] text-ink">{stepTitle(step)}</span>
              {hint && <span className={cn("text-[13px] leading-[18px] tracking-[0.015em]", step.status === "failed" ? "text-danger" : "text-ink-secondary")}>{hint}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function StartFreshDialog({ bridge, onClose }: { bridge: Bridge; onClose: () => void }) {
  const [view, setView] = useState<StartFreshView | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const phase = view?.phase ?? "idle";
  const closable = phase === "idle" && !asking;
  useDialogKeys(sheet, () => { if (closable) onClose(); });

  useEffect(() => {
    let live = true;
    void bridge.preview().then((next) => { if (live) setView(next); }, () => {});
    const stop = bridge.onChanged((next) => { if (live) setView(next); });
    return () => { live = false; stop(); };
  }, [bridge]);

  const act = (work: Promise<StartFreshView>) => {
    setAsking(true);
    setError("");
    void work
      .then(setView, (cause: unknown) => setError(t("startFresh.failed", { error: friendlyError(cause) })))
      .finally(() => setAsking(false));
  };
  const ready = startFreshTyped(typed);

  const title = phase === "idle" ? t("startFresh.title")
    : phase === "running" ? t("startFresh.progressTitle")
    : phase === "partial" ? t("startFresh.partialTitle")
    : t("startFresh.doneTitle");

  return (
    <ModalLayer>
      <div data-settings-sheet data-settings-look="simple" className="settings-scrim z-[60]">
        <div aria-hidden="true" data-modal-scrim className="settings-backdrop" style={compactBackdropStyle} onMouseDown={() => { if (closable) onClose(); }} />
        <div ref={sheet} role="alertdialog" aria-modal="true" aria-labelledby="start-fresh-title" aria-describedby="start-fresh-warning" tabIndex={-1}
          data-start-fresh-dialog={phase} style={compactSheetStyle(480)} className="settings-dialog">
          <section className="settings-panel min-h-0">
            {closable && (
              <button type="button" aria-label={t("common.close")} onClick={onClose} className="settings-close">
                <Icon name="close" size={14} />
              </button>
            )}
            <header className="settings-pane-header">
              <h2 id="start-fresh-title" className="settings-pane-title">{title}</h2>
            </header>
            <div className="settings-scroll">
              <div className="settings-pane" style={{ gap: 16, paddingBottom: 12 }}>
                {phase === "idle" ? (
                  <>
                    <p id="start-fresh-warning" className="m-0 flex items-start gap-2 px-2.5 text-[13px] leading-[18px] tracking-[0.015em] text-danger">
                      <span className="mt-px flex shrink-0"><Icon name="exclamation-circle" size={16} /></span>
                      {t("startFresh.warning")}
                    </p>
                    <div className="flex flex-col gap-1.5">
                      <p className={HINT}>{t("startFresh.lead")}</p>
                      <div className={cn(SIMPLE_CARD, "px-3 py-2.5")}>
                        <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-[13px] leading-[18px] tracking-[0.015em] text-ink marker:text-ink/40">
                          <li>{t("startFresh.list.bots")}</li>
                          <li>{t("startFresh.list.local")}</li>
                        </ul>
                      </div>
                    </div>
                    <label className="flex flex-col gap-1.5">
                      <span className="px-3 text-[13px] leading-[18px] tracking-[0.015em] text-ink-secondary">{t("startFresh.typeLabel", { phrase: START_FRESH_PHRASE })}</span>
                      <TextField data-autofocus data-start-fresh-input value={typed} onValueChange={setTyped} autoComplete="off" spellCheck={false}
                        placeholder={START_FRESH_PHRASE} aria-label={t("startFresh.typeLabel", { phrase: START_FRESH_PHRASE })}
                        onEnter={() => { if (ready && !asking) act(bridge.run(typed)); }} />
                    </label>
                  </>
                ) : (
                  <>
                    {phase === "partial" && <p id="start-fresh-warning" className={HINT}>{t("startFresh.partialBody")}</p>}
                    {(phase === "done" || phase === "restarting") && <p id="start-fresh-warning" className={HINT}>{t("startFresh.doneBody")}</p>}
                    {view && <Steps steps={view.steps} />}
                  </>
                )}
                {error && <p role="alert" className="m-0 px-3 text-[13px] leading-[18px] text-danger">{error}</p>}
              </div>
            </div>
            {phase !== "running" && <div className="flex shrink-0 items-center justify-end gap-2 px-6 pb-5 pt-1">
              {phase === "idle" && (
                <>
                  <Button disabled={asking} onClick={onClose}>{t("startFresh.cancel")}</Button>
                  <Button look="danger" data-start-fresh-confirm disabled={!ready} busy={asking} onClick={() => act(bridge.run(typed))}>{t("startFresh.confirm")}</Button>
                </>
              )}
              {phase === "partial" && (
                <>
                  <Button data-start-fresh-finish disabled={asking} onClick={() => act(bridge.finish())}>{t("startFresh.finishAnyway")}</Button>
                  <Button look="primary" data-start-fresh-retry busy={asking} onClick={() => act(bridge.retry())}>{t("startFresh.retry")}</Button>
                </>
              )}
              {(phase === "done" || phase === "restarting") && (
                <Button look="primary" data-start-fresh-restart data-autofocus busy={asking || phase === "restarting"} busyLabel={t("startFresh.restarting")} onClick={() => act(bridge.finish())}>{t("startFresh.restart")}</Button>
              )}
            </div>}
          </section>
        </div>
      </div>
    </ModalLayer>
  );
}
