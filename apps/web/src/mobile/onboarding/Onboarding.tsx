import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { ClipboardPaste, QrCode } from "../../icons";
import { TextField } from "@/components/atoms/TextField";
import { TextButton } from "@/components/atoms/TextButton";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";
import { t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { THEME_SKINS } from "@/lib/skins";
import type { MobileConnectionRecord } from "../../../../../packages/shared/mobile-link";
import { RELEASES_PAGE } from "../../../../../packages/shared/release-notes";
import { haptic } from "../haptics";
import { TakoPicture } from "@/components/molecules/TakoPicture";
import { useKeyboardSync } from "../keyboard";
import { usePlatform, type CameraPermission } from "../platform";
import { LINK_DEADLINE_MS, linkDeadline, PairError, pairingLinkIsNewer, readScanned, redeemPairing, type TypedPairing } from "../connection/pair";
import { Scanner } from "./Scanner";
import { MascotTrio } from "./SkyScene";
import { BackButton, ErrorLine, HEADLINE, LINE, Screen, StepPane } from "./parts";

export type Step = "welcome" | "confirm" | "scan" | "paste";
type Failure = { code: PairError["code"]; name: string; companion: boolean };

function installationName(payload: TypedPairing | null, fallback = t("mobile.pair.workspace")): string {
  if (payload?.name) return payload.name;
  try { return new URL(payload?.origin ?? "").host; } catch { return fallback; }
}

function Failed({ failure }: { failure: Failure }) {
  const key = failure.code === "unreachable" && failure.companion ? "network" : failure.code;
  return (
    <ErrorLine>
      <span className="block font-semibold">{t(`mobile.onboarding.err.${key}.title` as Parameters<typeof t>[0])}</span>
      <span className="block text-ink-secondary">{upperFirst(t(`mobile.onboarding.err.${key}.body` as Parameters<typeof t>[0], { name: failure.name }))}</span>
    </ErrorLine>
  );
}

export function Onboarding({ initial = null, reason = null, startAtLink = false, onLinked, onCancel }: {
  initial?: TypedPairing | null;
  startAtLink?: boolean;
  reason?: "revoked" | null;
  onLinked(record: MobileConnectionRecord, token: string, name: string): void | Promise<void>;
  onCancel?: () => void;
}) {
  const platform = usePlatform();
  const [step, setStep] = useState<Step>(initial ? "confirm" : "welcome");
  const [confirm, setConfirm] = useState<TypedPairing | null>(initial);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [scanFailed, setScanFailed] = useState(false);
  const leave = () => onCancel?.();
  const [value, setValue] = useState("");
  const locked = useRef(false);
  const fieldId = useId();
  const mainRef = useRef<HTMLElement>(null);
  useKeyboardSync(platform, mainRef);

  useEffect(() => {
    platform.setStatusBar?.(step === "scan" || document.documentElement.dataset.skin === THEME_SKINS.dark ? "light" : "dark");
  }, [platform, step]);

  const attempt = useRef<AbortController | null>(null);
  const cancelLink = () => {
    if (!attempt.current) return;
    attempt.current.abort();
    attempt.current = null;
    locked.current = false;
    setBusy(false);
  };
  const go = (next: Step) => { cancelLink(); setFailure(null); setScanFailed(false); setValue(""); setStep(next); };
  const [cameraDenied, setCameraDenied] = useState(false);

  const redeem = async (text: string | TypedPairing, from: Step) => {
    if (locked.current) return;
    locked.current = true;
    const controller = new AbortController();
    attempt.current = controller;
    const live = () => !controller.signal.aborted;
    setBusy(true);
    setFailure(null);
    setScanFailed(false);
    let payload: TypedPairing | null = typeof text === "string" ? null : text;
    try {
      if (typeof text === "string") {
        const scanned = readScanned(text);
        if (scanned?.kind === "store") throw new PairError("store-qr");
        if (pairingLinkIsNewer(text)) throw new PairError("newer-app");
        if (scanned?.kind === "pair") payload = scanned.payload;
        else throw new PairError("invalid");
      }
      const work = new AbortController();
      const result = await linkDeadline((async () => {
        if (!payload) throw new PairError("invalid");
        return redeemPairing(payload, platform, work.signal);
      })(), LINK_DEADLINE_MS, controller.signal).finally(() => work.abort());
      if (!live()) return;
      const name = result.record.label || installationName(payload);
      await linkDeadline(Promise.resolve(onLinked(result.record, result.token, name)), LINK_DEADLINE_MS + 5_000);
    } catch (error) {
      if (!live()) return;
      haptic("error");
      setFailure({ code: error instanceof PairError ? error.code : "unreachable", name: installationName(payload, t("mobile.connection.yourComputer")), companion: payload?.transport === "companion" });
      if (from === "scan") { setStep("paste"); setScanFailed(true); }
    } finally {
      if (attempt.current === controller) {
        attempt.current = null;
        locked.current = false;
        setBusy(false);
      }
    }
  };

  const openScanner = async () => {
    setFailure(null);
    setCameraDenied(false);
    const camera = platform.camera;
    if (!camera) { go("paste"); return; }
    let state: CameraPermission = await camera.permission().catch(() => "prompt");
    if (state === "prompt") {
      state = await camera.request().catch(() => "denied" as const);
      if (state === "granted") await new Promise((resolve) => setTimeout(resolve, 450));
    }
    if (state === "granted") go("scan");
    else { haptic("error"); setCameraDenied(true); }
  };
  const cameraLine = cameraDenied ? (
    <ErrorLine action={platform.camera?.openSettings ? <TextButton data-camera-settings="" onClick={() => void platform.camera?.openSettings?.()} className="-ms-1.5 mt-1">{t("mobile.onboarding.openSettings")}</TextButton> : null}>
      <span className="block font-semibold">{t("mobile.onboarding.deniedTitle")}</span>
      {t("mobile.onboarding.deniedBody")}
    </ErrorLine>
  ) : null;
  const paste = async () => {
    const text = await platform.readClipboard?.();
    if (text) setValue(text.trim());
  };

  const onBack = useRef<() => boolean>(() => false);
  onBack.current = () => {
    cancelLink();
    const canClose = Boolean(startAtLink && onCancel);
    switch (step) {
      case "welcome": if (canClose) leave(); return canClose;
      case "confirm": setConfirm(null); setFailure(null); if (canClose) leave(); else go("welcome"); return true;
      default: go("welcome"); return true;
    }
  };
  const backListener = useRef(() => onBack.current());
  useEffect(() => platform.onBack?.(backListener.current), [platform]);
  const firstScreen = step === "welcome" && !busy && !(startAtLink && onCancel);
  useEffect(() => platform.backAtRoot?.(backListener.current, firstScreen), [platform, firstScreen]);

  const back = (to: Step = "welcome") => <BackButton onClick={() => go(to)} />;
  const close = startAtLink && onCancel ? <BackButton close onClick={leave} /> : null;
  const download = (
    <p className="mt-5 text-body text-ink-secondary">
      {t("mobile.entry.noApp")}{" "}
      <TextButton look="accent" className="-ms-1.5" onClick={() => void platform.openExternal(RELEASES_PAGE)}>{t("mobile.entry.download")}</TextButton>
    </p>
  );

  return (
    <main ref={mainRef} className="tako-mobile relative size-full overflow-hidden bg-app text-ink" data-scan-clear aria-busy={busy}>
      <AnimatePresence mode="wait" initial={false}>
        {step === "welcome" && (
          <StepPane id="welcome">
            <Screen top={close} art={<MascotTrio scale={1.4} />} actions={<>
              <Button look="primary" size="page" icon={<QrCode />} data-entry="scan" onClick={() => void openScanner()} className="w-full">{t("mobile.entry.scan")}</Button>
              <Button look="quiet" icon={<ClipboardPaste />} data-entry="paste" onClick={() => go("paste")} className="w-full">{t("mobile.onboarding.pasteLink")}</Button>
            </>}>
              {reason === "revoked" && <ErrorLine>{t("mobile.pair.revoked")}</ErrorLine>}
              <h1 className={`${HEADLINE} ${reason === "revoked" ? "mt-5" : ""}`}>{t(startAtLink ? "mobile.entry.addTitle" : "mobile.entry.title")}</h1>
              <p className={LINE}>{t("mobile.entry.body").replace(" › ", "\u00a0›\u00a0")}</p>
              {cameraLine}
              {download}
            </Screen>
          </StepPane>
        )}

        {step === "confirm" && confirm && (
          <StepPane id="confirm">
            <Screen art={<TakoPicture look="laptop" size={96} />} actions={<>
              <Button look="primary" size="page" busy={busy} onClick={() => void redeem(confirm, "confirm")} className="w-full">{t("mobile.pair.link")}</Button>
              <Button look="quiet" data-link-cancel="" onClick={() => { cancelLink(); setConfirm(null); setFailure(null); if (onCancel && startAtLink) leave(); else go("welcome"); }} className="w-full">{t("mobile.pair.cancel")}</Button>
            </>}>
              <h1 className={HEADLINE}>{t("mobile.pair.confirm", { name: installationName(confirm) })}</h1>
              <p className={LINE}>{t("mobile.onboarding.confirmBody")}</p>
              {failure && <Failed failure={failure} />}
            </Screen>
          </StepPane>
        )}

        {step === "paste" && (
          <StepPane id={step}>
            <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(event) => { event.preventDefault(); if (value.trim()) void redeem(value, step); }}>
              <div className="flex h-[calc(var(--m-safe-top)+60px)] shrink-0 items-end px-4 pb-2">{back()}</div>
              <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pt-4 in-data-[keyboard=open]:pt-0 text-center">
                <span className="mb-5 flex in-data-[keyboard=open]:hidden"><TakoPicture look="laptop" size={96} /></span>
                <h1 className={HEADLINE}>{t("mobile.onboarding.pasteTitle")}</h1>
                <p className={LINE}>{t("mobile.onboarding.pasteBody")}</p>
                <div className="mt-7 w-full text-left in-data-[keyboard=open]:mt-4">
                  <label htmlFor={fieldId} className="mb-1.5 block px-2.5 text-lead font-medium text-ink">{t("mobile.onboarding.pasteLabel")}</label>
                  <div className="flex w-full items-center gap-2">
                    <TextField id={fieldId} autoFocus value={value} disabled={busy} onValueChange={(next) => { setValue(next); setFailure(null); }}
                      inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="tako://pair?..." wrong={Boolean(failure)}
                      className="flex-1" />
                    {platform.readClipboard && <IconButton look="filled" size="large" label={t("mobile.onboarding.pasteFromClipboard")} onClick={() => void paste()}><ClipboardPaste size={20} /></IconButton>}
                  </div>
                  {failure && <Failed failure={failure} />}
                  {cameraLine}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-center gap-1 px-6 pb-[calc(max(var(--m-kb,0px),var(--m-safe-bottom))+12px)] pt-3">
                {scanFailed && !value.trim() && !busy
                  ? <Button look="primary" size="page" icon={<QrCode />} data-scan-again="" onClick={() => void openScanner()} className="w-full">{t("mobile.onboarding.scanAgain")}</Button>
                  : <Button look="primary" size="page" busy={busy} type="submit" disabled={!value.trim()} className="w-full">{t(failure ? "mobile.onboarding.retry" : "mobile.pair.link")}</Button>}
              </div>
            </form>
          </StepPane>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {step === "scan" && (
          <Scanner key="scan" platform={platform} busy={busy}
            onCode={(text) => void redeem(text, "scan")}
            onClose={() => go("welcome")} onPaste={() => go("paste")}
            onDenied={() => { haptic("error"); go("welcome"); setCameraDenied(true); }} />
        )}
      </AnimatePresence>
    </main>
  );
}
