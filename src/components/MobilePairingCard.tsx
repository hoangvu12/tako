import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Apple, ChevronLeft, CircleAlert, Clock, Link, Smartphone } from "../icons";
import { PairingQr } from "./PairingQr";

import { pairingQrLink, type MobileDevice, type MobilePairingRequest, type MobilePairingResponse } from "../../shared/mobile-link";
import { companionBridge } from "@/lib/companion-bridge";
import { desktopShowsOtherServer } from "@/lib/other-server";
import { relayBeforePairing } from "@/lib/phone-relay";
import { copyText, type CopyFeedback } from "@/lib/copy-text";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { requireUserPresence } from "@/lib/user-presence";
import { api, ApiError } from "@/state/store";
import { lastSeen, minutesLeft } from "../lib/pairing-time";
import { haptic } from "../mobile/haptics";
import { Card as RowsCard, ItemRow, NoteRow, reducedMotion, WIPE_MS } from "./ListRows";
import { StoreMark } from "./ui/StoreMarks";
import { PRIMARY, QUIET, TILE } from "./onboarding/FunnelSteps";
import { friendlyError } from "@/lib/plain-error";
import { ANDROID_APP_URL, storeUrl } from "../mobile/connection/phone-update";

const PHONE_ACCESS_COMMAND = "duskbot setup";

export function platformLabelKey(platform: string) {
  return platform === "ios" ? "settings.mobile.ios" : platform === "android" ? "settings.mobile.android" : "settings.mobile.phone";
}

export function newDeviceSince(before: readonly string[], after: readonly MobileDevice[]): MobileDevice | null {
  const known = new Set(before);
  return after.find((device) => !known.has(device.id)) ?? null;
}

const pill = "rounded-full bg-ink/5 px-2 py-0.5 text-[12px] leading-4 text-ink-secondary";
const quietButton = cn(QUIET, "font-medium hover:bg-ink/5 disabled:opacity-50");

/** The phone page's pieces, for a caller that lays them out around its own pairing code. */
export interface PhoneParts {
  /** the link screen, or the short header over the linked phones once one is in */
  top: ReactNode;
  /** the link screen is up: the caller keeps its own extras out of the way */
  stepping: boolean;
  phones: ReactNode;
  version?: number;
  onSessionChanged?: () => void;
}

type Flow = "loading" | "home" | "platform" | "link";
export type PhoneKind = "ios" | "android";


/** a live code is swapped for a new one this long before it ends, so the screen never shows a dead code */
export const RENEW_BEFORE_MS = 60_000;
/** silent swaps after the one the person asked for: about an hour with the screen open, then it ends and says so */
export const AUTO_RENEWALS = 5;

/** what the link screen shows: the qr's link and the typed code */
type Offer = { qr: string; code: string | null; expiresAt: number };

/** waits before each retry of a code that could not be made, while a connection comes back */
export const MINT_RETRY_MS = [1_500, 4_000] as const;

/** why no phone can reach this workspace: a server needs its setup command, or this computer's phone access did not start */
export type NoRoute = "server" | "computer";

export function noRouteFix(remote: boolean): NoRoute {
  return remote || typeof window === "undefined" || !window.duskDesktop || desktopShowsOtherServer() ? "server" : "computer";
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const retryable = (cause: unknown) => !(cause instanceof ApiError && cause.status >= 400 && cause.status < 500);

export function MobilePairingCard({ remote, cloudHome = false, direct, children }: {
  remote: boolean;
  /** a dusk cloud refuses phone codes (server/index.ts createMobileLink refusal), so no phone links here */
  cloudHome?: boolean;
  /** lays the pieces out; null when this workspace may not link phones */
  children?: (phone: PhoneParts | null) => ReactNode;
  /** the code at once, for either phone, with no linked phones or phone picker around it; Done after a link calls onDone */
  direct?: { onDone(): void };
}) {
  const [devices, setDevices] = useState<MobileDevice[] | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [flow, setFlow] = useState<Flow>("loading");
  const [kind, setKind] = useState<PhoneKind>("ios");
  const linking = useRef(false);
  linking.current = flow === "link";
  const [copied, setCopied] = useState<CopyFeedback>("idle");
  const [pairedName, setPairedName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unreachable, setUnreachable] = useState<NoRoute | null>(null);
  const [commandCopied, setCommandCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const generation = useRef(0);
  const renewals = useRef(0);
  const baseline = useRef<string[] | null>(null);
  const stepId = useId();
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // every link starts at the phone picker, whatever was picked before
  const start = (): Flow => direct ? "link" : "platform";

  const loadDevices = useCallback(async (epoch: number) => {
    try {
      const body = await api<{ devices: MobileDevice[]; current: string | null }>("/api/mobile/devices");
      if (generation.current !== epoch) return;
      setDevices(body.devices);
      setFlow((at) => at === "loading" ? (body.devices.length && !direct ? "home" : start()) : at);
      if (baseline.current) {
        const added = newDeviceSince(baseline.current, body.devices);
        if (added) {
          baseline.current = null;
          setOffer(null);
          setPairedName(added.name);
          haptic("success");
        }
      }
    } catch (cause) {
      if (generation.current !== epoch) return;
      if (cause instanceof ApiError && cause.status === 403) {
        baseline.current = null;
        setOffer(null);
        setHidden(true);
      } else {
        setError(friendlyError(cause, t("settings.mobile.error")));
        setFlow((at) => at === "loading" ? start() : at);
        haptic("error");
      }
    }
  }, []);

  useEffect(() => {
    const epoch = ++generation.current;
    baseline.current = null;
    setDevices(null);
    setOffer(null);
    setHidden(false);
    setBusy(false);
    setRemoving(null);
    setPairedName(null);
    setFlow("loading");
    setError(null);
    moved.current = false;
    void loadDevices(epoch);
    return () => { generation.current += 1; };
  }, [loadDevices, remote]);

  // the link screen makes its code as soon as it is up, the first time included
  useEffect(() => {
    if (flow === "link" && devices && !offer && !busy && pairedName === null && error === null) void create();
  }, [flow, devices]);

  useEffect(() => {
    if (!offer) return;
    const epoch = generation.current;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const clock = setInterval(() => setNow(Date.now()), 1_000);
    const poll = async () => {
      await loadDevices(epoch);
      if (!cancelled) timer = setTimeout(() => void poll(), 2_000);
    };
    timer = setTimeout(() => void poll(), 2_000);
    return () => { cancelled = true; clearTimeout(timer); clearInterval(clock); };
  }, [loadDevices, offer]);

  // while the screen is up, a code is replaced before it ends; the old one keeps working until its own end
  useEffect(() => {
    if (!offer || flow !== "link" || pairedName !== null || renewals.current >= AUTO_RENEWALS) return;
    const epoch = generation.current;
    const timer = setTimeout(() => {
      renewals.current += 1;
      void mint().then((body) => {
        if (generation.current === epoch && linking.current) { setOffer(body); setNow(Date.now()); setCopied("idle"); }
      }).catch(() => {});
    }, Math.max(0, offer.expiresAt - RENEW_BEFORE_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [offer, flow, pairedName]);

  /** One offer carries both the qr's link and the typed code; a live one is reused. */
  async function create(fresh = false) {
    if (busy || !devices) return;
    setCopied("idle");
    if (!fresh && offer && offer.expiresAt > Date.now() && pairedName === null) return;
    const epoch = generation.current;
    setBusy(true);
    setError(null);
    setPairedName(null);
    setOffer(null);
    baseline.current = null;
    renewals.current = 0;
    try {
      if (!(await requireUserPresence())) {
        // a check that did not pass (cancelled, failed or timed out) says so with another try, never a placeholder that waits
        if (generation.current === epoch) setError(t("settings.phone.notConfirmed"));
        return;
      }
      if (generation.current !== epoch) return;
      const body = await mintWithRetries(epoch);
      if (!body || generation.current !== epoch) return;
      baseline.current = (devices ?? []).map((device) => device.id);
      setOffer(body);
      setNow(Date.now());
    } catch (cause) {
      if (generation.current !== epoch) return;
      setUnreachable(cause instanceof ApiError && cause.body?.code === "unreachable" ? noRouteFix(remote) : null);
      setError(friendlyError(cause, t("settings.mobile.error")));
      haptic("error");
    } finally {
      if (generation.current === epoch) setBusy(false);
    }
  }

  async function mintWithRetries(epoch: number): Promise<Offer | null> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await mint();
      } catch (cause) {
        const wait = MINT_RETRY_MS[attempt];
        if (wait === undefined || !retryable(cause)) throw cause;
        await pause(wait);
        if (generation.current !== epoch) return null;
      }
    }
  }

  async function mint(): Promise<Offer> {
    const request: MobilePairingRequest = {};
    const companion = remote ? null : companionBridge();
    if (companion) {
      try {
        request.companion = (await companion.start()).endpoints;
      } catch {}
      await relayBeforePairing();
    }
    const body = await api<MobilePairingResponse>("/api/mobile/pairing", { method: "POST", body: JSON.stringify(request) });
    return { qr: pairingQrLink(body.link, body.code), code: body.code, expiresAt: body.expiresAt };
  }

  function pick(next: PhoneKind) {
    haptic("pick");
    setKind(next);
    go("link");
  }

  function go(to: Flow) {
    moved.current = true;
    setError(null);
    setPairedName(null);
    if (to === "home") setOffer(null);
    setFlow(to);
  }

  const onSessionChanged = useCallback(() => void loadDevices(generation.current), [loadDevices]);

  async function remove(id: string) {
    const epoch = generation.current;
    setRemoving(id);
    setError(null);
    let gone = false;
    try {
      await api(`/api/mobile/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
      gone = true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        gone = true;
      } else if (generation.current === epoch) {
        setError(friendlyError(cause, t("settings.mobile.error")));
        haptic("error");
      }
    } finally {
      if (generation.current === epoch) {
        if (gone) {
          await loadDevices(epoch);
          setVersion((n) => n + 1);
        }
        setRemoving(null);
      }
    }
  }

  async function copyCode() {
    if (!offer?.code) return;
    const epoch = generation.current;
    const result = await copyText(offer.code);
    if (generation.current === epoch && result !== "empty") {
      setCopied(result);
      if (result === "failed") haptic("error");
    }
  }

  if (hidden || cloudHome) return children ? <>{children(null)}</> : null;
  const expired = offer !== null && offer.expiresAt <= now;
  const linked = pairedName !== null;
  const groupedCode = offer?.code?.replace(/[^a-z0-9]/gi, "").match(/.{1,4}/g)?.join(" ");
  const hasPhones = (devices?.length ?? 0) > 0;
  const view = flow === "link" && linked ? "done" : flow;
  const failed = error !== null && offer === null && !busy;

  const heading = (live: boolean, title: ReactNode, sub?: ReactNode, linked = false) => (
    <div className="flex flex-col items-center text-center">
      {linked && <Link size={32} className="place-mark mb-4 text-ink-secondary" />}
      <h3 id={live ? stepId : undefined} ref={live ? stepHeading : undefined} tabIndex={-1} className="m-0 text-balance text-[22px] font-normal leading-7 tracking-[-0.02em] text-ink outline-none">{title}</h3>
      {sub && <p className="m-0 mt-1.5 max-w-[400px] text-pretty text-[14px] leading-5 text-ink-secondary">{sub}</p>}
    </div>
  );

  // the qr's white tile, the same size whatever it holds, so nothing jumps while a code is made or renewed. level L: a
  // screen does not smudge, and the long link gets bigger modules that a camera reads from further away
  const qrTile = (value: string | null, label: string) => (
    <div role="img" aria-label={label} aria-busy={!value} data-phone-qr={value ?? ""} className="flex size-[256px] shrink-0 items-center justify-center rounded-[16px] bg-white p-4">
      {value ? <PairingQr value={value} size={224} level="L" includeMargin={false} bgColor="#ffffff" fgColor="#000000" shapeRendering="crispEdges" aria-hidden="true" />
        : <span className="size-[224px] animate-pulse rounded-[8px] bg-[#1b1b1f]/[0.06] motion-reduce:animate-none" />}
    </div>
  );

  const ios = kind === "ios";
  // apple's badge, cut down to the step's row and drawn in the page's ink: dark on a light skin, light on a dark one. its
  // hit area reaches 44px past the drawn 32
  const appStoreBadge = (
    <a data-phone-app-store="" href={storeUrl("ios")} target="_blank" rel="noreferrer" aria-label={t("settings.phone.appStoreLabel")}
      className="relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[8px] bg-ink ps-2.5 pe-3 text-[13px] font-semibold leading-4 tracking-[-0.01em] text-app transition-opacity duration-150 ease-[ease] before:absolute before:-inset-y-1.5 before:inset-x-0 hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none">
      <Apple size={15} aria-hidden="true" className="-mt-px" />{t("settings.phone.appStore")}
    </a>
  );

  const apkBadge = (text = t("settings.phone.apk")) => (
    <a data-phone-apk="" href={ANDROID_APP_URL} target="_blank" rel="noreferrer" aria-label={t("settings.phone.apkLabel")}
      className="relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[8px] bg-ink ps-3 pe-3 text-[13px] font-semibold leading-4 tracking-[-0.01em] text-app transition-opacity duration-150 ease-[ease] before:absolute before:-inset-y-1.5 before:inset-x-0 hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none">
      {text}
    </a>
  );

  const backBar = (to: Flow | null) => to && (
    <div className="-ms-1.5 flex h-11 items-center">
      <button type="button" data-pairing-back="" onClick={() => go(to)}
        className="inline-flex min-h-11 items-center gap-0.5 rounded-full py-1 pe-3 ps-1.5 text-[13px] leading-[18px] text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none">
        <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" className="rtl:-scale-x-100" />{t(to === "platform" ? "settings.phone.otherPhone" : "common.back")}
      </button>
    </div>
  );

  const countdown = offer && !expired && (renewals.current < AUTO_RENEWALS
    ? t("settings.mobile.renews", { minutes: minutesLeft(offer.expiresAt - RENEW_BEFORE_MS, now) })
    : t("settings.mobile.expires", { minutes: minutesLeft(offer.expiresAt, now) }));

  const phoneCard = (option: PhoneKind) => {
    const apple = option === "ios";
    return (
      <button type="button" data-phone-platform={option} onClick={() => pick(option)}
        className={cn(TILE, "flex min-h-[176px] min-w-0 flex-col items-start justify-between gap-6 p-5 text-start")}>
        <span className="flex w-full items-start justify-between gap-2">
          <span className="flex size-14 items-center justify-center"><StoreMark name={apple ? "apple" : "android"} scale={2} /></span>
        </span>
        <span className="flex flex-col gap-0.5">
          <span className="text-[16px] font-medium leading-6 text-ink">{t(apple ? "settings.phone.iphone" : "settings.phone.android")}</span>
          <span className="text-[13px] leading-[18px] text-ink-secondary">{t(apple ? "settings.phone.iphoneSub" : "settings.phone.androidSub")}</span>
        </span>
      </button>
    );
  };

  const platformStep = (live: boolean) => (
    <div data-phone-choose="" className="flex flex-col items-center gap-6">
      {heading(live, t("settings.phone.whichTitle"), t("settings.phone.whichSub"))}
      <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">{phoneCard("ios")}{phoneCard("android")}</div>
    </div>
  );

  // one numbered step on one line, the same weight as the other
  const step = (n: number, title: ReactNode, end?: ReactNode) => (
    <li className="flex min-h-11 min-w-0 items-center gap-3">
      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink/[0.07] text-[12px] font-medium leading-4 text-ink">{n}</span>
      <span className="min-w-0 flex-1 text-pretty text-[14px] leading-5 text-ink">{title}</span>
      {end}
    </li>
  );

  const steps = (second: ReactNode) => (failed && unreachable) ? null : (
    <ol data-phone-steps={kind} className="m-0 flex w-full list-none flex-col p-0 px-2">
      {ios ? step(1, t("settings.phone.getIos"), appStoreBadge) : step(1, t("settings.phone.getAndroid"), apkBadge())}
      {step(2, second)}
    </ol>
  );

  // the one card on the page: the qr, under it what to type, what to do with it, and the wait. Every state keeps its
  // rows, so a code that lands, renews, ends or fails changes what is in them and never the card's size
  const card = (tile: ReactNode, below: ReactNode, actions: ReactNode, status: ReactNode) => (
    <div data-phone-card="" className="flex min-h-[384px] w-full flex-col items-center rounded-[24px] bg-ink/[0.035] p-6">
      {failed ? failedBlock : expired ? expiredBlock : <>
        {tile}
        <div className="mt-4 flex min-h-8 items-center justify-center text-center">{below}</div>
        <div className="flex min-h-11 items-center justify-center">{actions}</div>
        <div className="mt-2 w-full">{status}</div>
      </>}
    </div>
  );

  const typed = offer && !offer.code
    ? <span className="max-w-[300px] text-pretty text-[13px] leading-[18px] text-ink-secondary">{t("settings.mobile.scanOnly")}</span>
    : offer && !expired
      ? <code aria-label={t("settings.mobile.code")} data-phone-code="" className="select-all whitespace-nowrap font-mono text-[20px] leading-8 tracking-[0.08em] text-ink">{groupedCode}</code>
      : <span aria-hidden="true" className={cn("block h-6 w-[160px] rounded-[6px] bg-ink/[0.06]", !expired && "animate-pulse motion-reduce:animate-none")} />;

  const codeActions = (
    <>
      <button type="button" data-phone-copy="" onClick={() => void copyCode()} disabled={!offer?.code || expired} className={quietButton} aria-live="polite">
        {t(copied === "copied" ? "settings.mobile.copied" : copied === "failed" ? "settings.mobile.copyFailed" : "settings.mobile.copyCode")}
      </button>
      <span aria-hidden="true" className="text-[13px] text-ink-tertiary">·</span>
      <button type="button" data-phone-new-code="" onClick={() => void create(true)} disabled={busy || !offer || expired} className={quietButton}>{t("settings.mobile.newCode")}</button>
    </>
  );

  // the wait and, under it, when the code changes; both rows stay while there is nothing to say
  const status = (waitingLine: string, countdownLine: ReactNode) => (
    <div role="status" className="flex flex-col items-center gap-0.5 text-center">
      <span className="flex items-center gap-2 text-[13px] leading-[18px] text-ink-secondary">
        <span aria-hidden="true" className="phone-link-wait inline-block size-1.5 shrink-0 rounded-full bg-ink-secondary" />{waitingLine}
      </span>
      <span className="min-h-4 text-[12px] leading-4 text-ink-tertiary">{countdownLine || " "}</span>
    </div>
  );

  // a code that could not be made, or ended, fills the card in place of its rows: one picture, one line, one way on
  const failedMark = <CircleAlert size={24} className="text-danger" />;
  const notice = (art: ReactNode, line: ReactNode, action: string, attrs: Record<string, string>, role: "alert" | "status") => (
    <div {...attrs} className="flex w-full flex-1 flex-col items-center justify-center gap-3 text-center">
      {art}
      <p role={role} className="m-0 max-w-[300px] text-pretty text-[14px] leading-5 text-ink-secondary">{line}</p>
      <button type="button" data-phone-new-code="" onClick={() => void create(true)} disabled={busy} className="ui-button ui-button-pill min-h-11">{action}</button>
    </div>
  );
  // a server of the person's own with no relay and no HTTPS address: the way on is a command on that server
  const copyCommand = async () => { if (await copyText(PHONE_ACCESS_COMMAND) !== "failed") setCommandCopied(true); };
  const unreachableBlock = (
    <div data-pairing-unreachable="" className="flex w-full flex-1 flex-col items-center justify-center gap-3 text-center">
      {failedMark}
      <p role="alert" className="m-0 max-w-[320px] text-pretty text-[14px] leading-5 text-ink-secondary">{t("settings.phone.unreachable")}</p>
      <code className="select-all rounded-[10px] bg-ink/[0.06] px-3 py-1.5 font-mono text-[13px] text-ink">{PHONE_ACCESS_COMMAND}</code>
      <div className="flex items-center gap-2">
        <button type="button" data-phone-access-copy="" onClick={() => void copyCommand()} className="ui-button ui-button-pill min-h-11">{t(commandCopied ? "settings.phone.commandCopied" : "settings.phone.copyCommand")}</button>
        <button type="button" data-phone-new-code="" onClick={() => void create(true)} disabled={busy} className={quietButton}>{t("settings.phone.tryAgain")}</button>
      </div>
    </div>
  );
  const failedBlock = unreachable === "server" ? unreachableBlock
    : notice(failedMark, unreachable === "computer" ? t("settings.phone.computerUnreachable") : error, t("settings.phone.tryAgain"), { "data-pairing-failed": "" }, "alert");
  const expiredBlock = notice(<Clock size={24} className="text-ink-secondary" />, t("settings.mobile.expired"), t("settings.mobile.newCode"), { "data-phone-expired": "" }, "status");

  // one centred column: what this is, the card, then the two steps
  const column = (live: boolean, attrs: Record<string, string>, title: string, sub: ReactNode, body: ReactNode, second: ReactNode) => (
    <div {...attrs} className="mx-auto flex w-full max-w-[400px] flex-col items-center gap-6">
      {heading(live, title, sub)}
      {body}
      {steps(second)}
    </div>
  );

  const linkCard = () => card(qrTile(offer?.qr ?? null, t("settings.mobile.qr")), typed, codeActions, status(t("mobile.desktop.waiting"), countdown));
  const localLink = (live: boolean) => column(live, { "data-phone-link": "" }, t(ios ? "settings.phone.linkIos" : "settings.phone.linkAndroid"), t("settings.phone.whichSub"),
    linkCard(), t(ios ? "settings.phone.openIos" : "settings.phone.openAndroid"));

  const doneStep = (live: boolean) => (
    <div role={live ? "status" : undefined} data-phone-linked="" className="flex flex-col items-center gap-6">
      {heading(live, t("mobile.desktop.linked", { name: pairedName ?? "" }), t("mobile.desktop.linkedHint"), true)}
      <button type="button" data-primary="" onClick={() => (direct ? direct.onDone() : go("home"))} className={PRIMARY}>{t("common.done")}</button>
    </div>
  );

  const loadingStep = <div aria-hidden="true" className="h-[300px] animate-pulse rounded-[20px] bg-ink/[0.035] motion-reduce:animate-none" />;

  // one page of the flow, its own way back sliding with it
  const page = (at: string, live: boolean) => (
    // the way back sits at the pane's left edge; the step itself keeps its centered column
    <div className="flex w-full flex-col gap-2 pb-2">
      {at === "link" ? backBar("platform") : at === "platform" ? backBar(hasPhones ? "home" : null) : null}
      <div className={cn("mx-auto w-full", at === "link" ? "max-w-[400px]" : "max-w-[560px]")}>
        {at === "link" ? localLink(live) : at === "platform" ? platformStep(live) : at === "done" ? doneStep(live) : loadingStep}
      </div>
    </div>
  );

  const top = view === "home" ? null : (
    <section aria-labelledby={stepId} data-phone-flow={view} className="flex w-full flex-col">
      {/* focus follows the swap onto the new page's heading */}
      <PhoneWipe at={view} layer={page} onSwap={() => requestAnimationFrame(() => { if (moved.current) stepHeading.current?.focus({ preventScroll: true }); })} />
    </section>
  );

  const phones = view === "home" ? (
    <RowsCard label={t("settings.phone.linkedTitle")} action={<LinkAnother onClick={() => go(start())} />}>
      {(devices ?? []).length === 0 ? (
        <NoteRow>{t("remote.serverPairing.noDevices")}</NoteRow>
      ) : (devices ?? []).map((device) => (
        <ItemRow key={device.id} icon={Smartphone} title={device.name} hint={t("settings.mobile.seen", { when: lastSeen(device.lastSeenAt, now) })}>
          <span className={pill}>{t(platformLabelKey(device.platform))}</span>
          {device.relay && <span className={pill}>{t("settings.mobile.relay")}</span>}
          <button type="button" onClick={() => void remove(device.id)} disabled={removing !== null} aria-label={t("mobile.desktop.removePhone", { name: device.name })} className="ui-button mobile-press min-h-11 min-w-11 rounded-full">{t("settings.mobile.remove")}</button>
        </ItemRow>
      ))}
      {error && <p role="alert" className="m-0 px-2.5 py-2 text-[13px] leading-[18px] text-danger">{error}</p>}
    </RowsCard>
  ) : null;

  const styles = (
  <style>{`
    @keyframes phone-link-wait { 0%, 100% { opacity: 1; } 50% { opacity: .3; } }
    .phone-link-wait { animation: phone-link-wait 1.6s ease-in-out infinite; }
    @media (prefers-reduced-motion: reduce) { .phone-link-wait { animation-play-state: paused; } }
    [data-reduced-motion="true"] .phone-link-wait { animation-play-state: paused; }
    .phone-wipe { display: grid; }
    .phone-wipe[data-wiping] { overflow: clip; }
    .phone-wipe-layer { position: relative; z-index: 0; grid-area: 1 / 1; min-width: 0; background-color: var(--color-app); animation-duration: ${WIPE_MS}ms; animation-timing-function: var(--dusk-ease-out); }
    .phone-wipe-layer[data-wipe-out] { pointer-events: none; animation-fill-mode: forwards; }
    .phone-wipe-layer[data-wipe="push"]:not([data-wipe-out]) { z-index: 1; animation-name: dusk-wipe-push-in; }
    .phone-wipe-layer[data-wipe="push"][data-wipe-out] { animation-name: dusk-wipe-push-out; }
    .phone-wipe-layer[data-wipe="pop"]:not([data-wipe-out]) { animation-name: dusk-wipe-pop-in; }
    .phone-wipe-layer[data-wipe="pop"][data-wipe-out] { z-index: 1; animation-name: dusk-wipe-pop-out; }
    .phone-wipe-layer[data-wipe="fade"] { animation-duration: 150ms; }
    .phone-wipe-layer[data-wipe="fade"]:not([data-wipe-out]) { z-index: 1; background-color: transparent; animation-name: dusk-fade-in; }
    .phone-wipe-layer[data-wipe="fade"][data-wipe-out] { animation-name: dusk-fade-out; }
  `}</style>
  );
  const directSteps = (failed && unreachable) ? null : (
    <ol data-phone-steps="any" className="m-0 mt-4 flex w-full list-none flex-col p-0 px-2">
      {step(1, t("settings.phone.getIos"), <span className="flex shrink-0 items-center gap-2">{appStoreBadge}{apkBadge(t("settings.phone.android"))}</span>)}
      {step(2, t("settings.phone.openIos"))}
    </ol>
  );
  const directView = () => {
    if (view === "done") return doneStep(true);
    if (flow !== "link") return loadingStep;
    return (
      <div data-phone-link="" data-phone-direct="" className="flex w-full flex-col">
        <p className="m-0 mb-3 text-pretty text-[13px] leading-[18px] tracking-[-0.08px] text-ink/68">{t("settings.phone.whichSub")}</p>
        {linkCard()}
        {directSteps}
      </div>
    );
  };

  const parts: PhoneParts = { top, stepping: view !== "home", phones, version, onSessionChanged };
  if (direct) return <>{styles}{directView()}</>;
  return (
    <>
      {styles}
      {children ? children(parts) : <div className="flex flex-col gap-5">{parts.top}{parts.phones}</div>}
    </>
  );
}

const PHONE_DEPTH: Partial<Record<string, number>> = { platform: 1, link: 2 };

/** The settings sub-page push (ListRows' WipeStack: 200ms, the app "out" curve) between the picker and a phone's link
 * page; any other change, or reduced motion, crossfades. Both pages share one grid cell while it runs, so the box keeps
 * the taller one's height and nothing below jumps. */
function PhoneWipe({ at, layer, onSwap }: { at: string; layer: (at: string, live: boolean) => ReactNode; onSwap: () => void }) {
  const [shown, setShown] = useState(at);
  const [wipe, setWipe] = useState<{ direction: "push" | "pop" | "fade"; from: string; id: number } | null>(null);
  if (at !== shown) {
    setShown(at);
    const from = PHONE_DEPTH[shown], to = PHONE_DEPTH[at];
    const slide = from !== undefined && to !== undefined && !reducedMotion();
    setWipe({ direction: slide ? (to > from ? "push" : "pop") : "fade", from: shown, id: (wipe?.id ?? 0) + 1 });
  }
  const swapped = useRef(onSwap);
  swapped.current = onSwap;
  useEffect(() => {
    if (!wipe) return;
    swapped.current();
    const timer = window.setTimeout(() => setWipe((current) => (current?.id === wipe.id ? null : current)), WIPE_MS + 50);
    return () => window.clearTimeout(timer);
  }, [wipe]);
  return (
    <div className="phone-wipe" data-wiping={wipe ? "" : undefined}>
      <div className="phone-wipe-layer" data-wipe={wipe?.direction}>{layer(at, true)}</div>
      {wipe && (
        <div key={`out:${wipe.id}`} aria-hidden="true" inert className="phone-wipe-layer" data-wipe={wipe.direction} data-wipe-out=""
          onAnimationEnd={(event) => { if (event.target === event.currentTarget) setWipe((current) => (current?.id === wipe.id ? null : current)); }}>
          {layer(wipe.from, false)}
        </div>
      )}
    </div>
  );
}

function LinkAnother({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" data-phone-link-another="" onClick={() => { haptic("pick"); onClick(); }} className="ui-button ui-button-pill mobile-press min-h-11">
      {t("mobile.desktop.linkAnother")}
    </button>
  );
}

/** One way to pair: its own tile with a small glyph, a lowercase name, and what it does. */
export function PairingTile({ id, icon, title, children, ...rest }: { id: string; icon: ReactNode; title: string; children: ReactNode; "data-pairing-tile"?: string }) {
  return (
    <section {...rest} aria-labelledby={id} className="flex min-w-0 flex-col gap-3 rounded-[12px] border-[0.5px] border-transparent bg-composer p-4">
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ink/5 text-ink">{icon}</span>
        <h4 id={id} className="m-0 min-w-0 truncate text-[14px] font-medium leading-5 text-ink">{title}</h4>
      </div>
      {children}
    </section>
  );
}
