import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { storeApp } from "@/lib/store-app";
import { AnimatePresence } from "motion/react";
import { ClipboardPaste, Keyboard, QrCode } from "../../icons";
import { WorkingDots } from "@/components/WorkingIndicator";
import { t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { THEME_SKINS } from "@/lib/skins";
import type { MobileConnectionRecord } from "../../../shared/mobile-link";
import { RELEASES_PAGE } from "../../../shared/release-notes";
import { haptic } from "../haptics";
import { PixelArt } from "../Illustration";
import { useKeyboardSync } from "../keyboard";
import { usePlatform, type CameraPermission } from "../platform";
import { LINK_DEADLINE_MS, linkDeadline, PairError, pairingLinkIsNewer, readScanned, redeemPairing, resolveTypedCode, type TypedPairing } from "../connection/pair";
import { Scanner } from "./Scanner";
import { MascotTrio } from "./SkyScene";
import { editCode, fullCode } from "./code-field";
import { BackButton, ErrorLine, FIELD, HEADLINE, LINE, PRIMARY, QUIET, Screen, StepPane } from "./parts";

export type Step = "welcome" | "confirm" | "scan" | "code" | "paste";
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

/** First launch to linked: scan the computer's QR code first, or type its code. The success moment and the hand-off to
 * Home belong to the connection gate. */
export function Onboarding({ initial = null, reason = null, startAtLink = false, onLinked, onCancel }: {
  initial?: TypedPairing | null;
  /** Linking another computer from inside the app: a way back out. */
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
  // a failed scan lands on the code screen with an empty field: its way forward is scanning again, not a dead submit
  const [scanFailed, setScanFailed] = useState(false);
  const leave = () => onCancel?.();
  const [value, setValue] = useState("");
  const locked = useRef(false);
  const fieldId = useId();
  const codeField = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  // a full code goes once by itself; typing it again after a change sends it again
  const sentCode = useRef<string | null>(null);
  useLayoutEffect(() => {
    const at = caret.current, input = codeField.current;
    caret.current = null;
    if (at !== null && input && document.activeElement === input) input.setSelectionRange(at, at);
  }, [value]);
  const mainRef = useRef<HTMLElement>(null);
  useKeyboardSync(platform, mainRef);

  useEffect(() => {
    platform.setStatusBar?.(step === "scan" || document.documentElement.dataset.skin === THEME_SKINS.dark ? "light" : "dark");
  }, [platform, step]);

  // the link under way: any way out of its screen (Cancel, Back, closing the scanner) stops it, and its answer is dropped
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
    let typedCode: string | null = null;
    try {
      if (typeof text === "string") {
        const scanned = readScanned(text);
        if (scanned?.kind === "store") throw new PairError("store-qr");
        // A link from a newer app is not a broken code: the phone must say so and ask to be updated.
        if (pairingLinkIsNewer(text)) throw new PairError("newer-app");
        if (scanned?.kind === "pair") payload = scanned.payload;
        else if (scanned?.kind === "code") typedCode = scanned.code;
        else throw new PairError("invalid");
      }
      // the code's lookup and the pairing share one deadline; its end stops their requests
      const work = new AbortController();
      const result = await linkDeadline((async () => {
        if (!payload && typedCode) payload = await resolveTypedCode(typedCode);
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
      if (from === "scan") { setStep("code"); setScanFailed(true); }
    } finally {
      if (attempt.current === controller) {
        attempt.current = null;
        locked.current = false;
        setBusy(false);
      }
    }
  };

  // the system's own camera question comes up over this screen the moment the scanner is asked for; a no stays here, said
  // in one line with the way to Settings
  const openScanner = async () => {
    setFailure(null);
    setCameraDenied(false);
    const camera = platform.camera;
    if (!camera) { go("code"); return; }
    let state: CameraPermission = await camera.permission().catch(() => "prompt");
    if (state === "prompt") {
      state = await camera.request().catch(() => "denied" as const);
      // the OS prompt pauses the app; the camera only opens once it is back in front
      if (state === "granted") await new Promise((resolve) => setTimeout(resolve, 450));
    }
    if (state === "granted") go("scan");
    else { haptic("error"); setCameraDenied(true); }
  };
  const cameraLine = cameraDenied ? (
    <ErrorLine action={platform.camera?.openSettings ? <button type="button" data-camera-settings="" onClick={() => void platform.camera?.openSettings?.()} className="mobile-press -ms-2 mt-1 flex min-h-11 items-center rounded-full px-2 text-[15px] font-semibold text-ink underline underline-offset-2">{t("mobile.onboarding.openSettings")}</button> : null}>
      <span className="block font-semibold">{t("mobile.onboarding.deniedTitle")}</span>
      {t("mobile.onboarding.deniedBody")}
    </ErrorLine>
  ) : null;
  const paste = async () => {
    const text = await platform.readClipboard?.();
    if (text) setValue(text.trim());
  };

  // android's back walks the same way the on-screen buttons do, and leaves the app from the first screen. without a
  // listener capacitor swallows the press, so back did nothing at all before pairing
  const onBack = useRef<() => boolean>(() => false);
  onBack.current = () => {
    cancelLink();
    const canClose = Boolean(startAtLink && onCancel);
    switch (step) {
      case "welcome": if (canClose) leave(); return canClose;
      case "paste": go("code"); return true;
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
    <p className="mt-5 text-[14px] leading-5 text-ink-secondary">
      {t("mobile.entry.noApp")}{" "}
      <button type="button" className="font-semibold text-ink underline underline-offset-2" onClick={() => void platform.openExternal(RELEASES_PAGE)}>{t("mobile.entry.download")}</button>
    </p>
  );

  return (
    <main ref={mainRef} className="dusk-mobile relative size-full overflow-hidden bg-app text-ink" data-scan-clear aria-busy={busy}>
      <AnimatePresence mode="wait" initial={false}>
        {step === "welcome" && (
          <StepPane id="welcome">
            <Screen top={close} art={<MascotTrio scale={1.4} />} actions={<>
              <button type="button" data-entry="scan" className={PRIMARY} onClick={() => void openScanner()}><QrCode size={20} />{t("mobile.entry.scan")}</button>
              <button type="button" data-entry="code" className={`${QUIET} gap-2`} onClick={() => go("code")}><Keyboard size={18} />{t("mobile.entry.code")}</button>
            </>}>
              {reason === "revoked" && <ErrorLine>{t("mobile.pair.revoked")}</ErrorLine>}
              <h1 className={`${HEADLINE} ${reason === "revoked" ? "mt-5" : ""}`}>{t(startAtLink ? "mobile.entry.addTitle" : "mobile.entry.title")}</h1>
              <p className={LINE}>{t(storeApp() ? "mobile.entry.bodyStore" : "mobile.entry.body")}</p>
              {cameraLine}
              {download}
            </Screen>
          </StepPane>
        )}

        {step === "confirm" && confirm && (
          <StepPane id="confirm">
            <Screen art={<PixelArt name="computer" size={84} />} actions={<>
              <button type="button" disabled={busy} className={PRIMARY} onClick={() => void redeem(confirm, "confirm")}>{busy ? <WorkingDots /> : t("mobile.pair.link")}</button>
              <button type="button" data-link-cancel="" className={QUIET} onClick={() => { cancelLink(); setConfirm(null); setFailure(null); if (onCancel && startAtLink) leave(); else go("welcome"); }}>{t("mobile.pair.cancel")}</button>
            </>}>
              <h1 className={HEADLINE}>{t("mobile.pair.confirm", { name: installationName(confirm) })}</h1>
              <p className={LINE}>{t("mobile.onboarding.confirmBody")}</p>
              {failure && <Failed failure={failure} />}
            </Screen>
          </StepPane>
        )}

        {(step === "code" || step === "paste") && (
          <StepPane id={step}>
            <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(event) => { event.preventDefault(); if (value.trim()) void redeem(value, step); }}>
              <div className="flex h-[calc(var(--m-safe-top)+60px)] shrink-0 items-end px-4 pb-2">{back(step === "paste" ? "code" : "welcome")}</div>
              <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pt-4 in-data-[keyboard=open]:pt-0 text-center">
                <PixelArt name="computer" size={76} className="mb-5 in-data-[keyboard=open]:hidden" />
                <h1 className={HEADLINE}>{t(step === "code" ? "mobile.onboarding.codeTitle" : "mobile.onboarding.pasteTitle")}</h1>
                <p className={LINE}>{t(step === "code" ? "mobile.entry.codeBody" : "mobile.onboarding.pasteBody")}</p>
                <div className="mt-7 w-full text-left in-data-[keyboard=open]:mt-4">
                  <label htmlFor={fieldId} className="mb-1.5 block px-1 text-[15px] font-medium text-ink">{t(step === "code" ? "mobile.onboarding.codeLabel" : "mobile.onboarding.pasteLabel")}</label>
                  {step === "code" ? (
                    <input ref={codeField} id={fieldId} autoFocus value={value} readOnly={busy}
                      onChange={(event) => {
                        const typed = event.target;
                        const next = editCode(value, typed.value, typed.selectionStart ?? typed.value.length);
                        caret.current = next.caret;
                        setValue(next.value);
                        if (failure) setFailure(null);
                        const full = fullCode(next.value);
                        if (full && sentCode.current !== full) { sentCode.current = full; void redeem(next.value, "code"); }
                        else if (!full) sentCode.current = null;
                      }}
                      inputMode="text" autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="one-time-code" placeholder="XXXX-XXXX-XXXX"
                      aria-invalid={Boolean(failure) || undefined}
                      className={`${FIELD} text-center font-mono text-[19px] tracking-[0.1em] placeholder:text-ink/[0.3]`} />
                  ) : (
                    <div className="flex w-full gap-2">
                      <input id={fieldId} autoFocus value={value} disabled={busy} onChange={(event) => { setValue(event.target.value); setFailure(null); }}
                        inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="duskbot://pair?..." aria-invalid={Boolean(failure) || undefined}
                        className={`${FIELD} flex-1`} />
                      {platform.readClipboard && <button type="button" onClick={() => void paste()} aria-label={t("mobile.onboarding.pasteFromClipboard")} className="mobile-press flex size-[52px] shrink-0 items-center justify-center rounded-[16px] bg-ink/[0.06] text-ink"><ClipboardPaste size={20} /></button>}
                    </div>
                  )}
                  {failure && <Failed failure={failure} />}
                  {cameraLine}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-center gap-1 px-6 pb-[calc(max(var(--m-kb,0px),var(--m-safe-bottom))+12px)] pt-3">
                {scanFailed && !value.trim() && !busy
                  ? <button type="button" data-scan-again="" className={PRIMARY} onClick={() => void openScanner()}><QrCode size={20} />{t("mobile.onboarding.scanAgain")}</button>
                  : <button type="submit" disabled={busy || !value.trim() || (step === "code" && !fullCode(value))} className={PRIMARY}>{busy ? <WorkingDots /> : t(failure ? "mobile.onboarding.retry" : "mobile.pair.link")}</button>}
                {step === "code" && <button type="button" className={QUIET} onClick={() => { setValue(""); setFailure(null); setStep("paste"); }}>{t("mobile.onboarding.pasteInstead")}</button>}
              </div>
            </form>
          </StepPane>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {step === "scan" && (
          <Scanner key="scan" platform={platform} busy={busy}
            onCode={(text) => void redeem(text, "scan")}
            onClose={() => go("welcome")} onEnterCode={() => go("code")} onPaste={() => go("paste")}
            onDenied={() => { haptic("error"); go("welcome"); setCameraDenied(true); }} />
        )}
      </AnimatePresence>
    </main>
  );
}
