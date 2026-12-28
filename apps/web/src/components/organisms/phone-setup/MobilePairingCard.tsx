import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, CircleAlert, Clock, Globe, Laptop, Link, Smartphone } from "@/icons";
import { PairingQr } from "./PairingQr";

import { pairingQrLink, type MobileDevice, type MobilePairingRequest } from "../../../../../../packages/shared/mobile-link";
import { companionBridge } from "@/lib/companion-bridge";
import { desktopShowsOtherServer } from "@/lib/other-server";
import { copyText, useCopyFeedback } from "@/lib/copy-text";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { requireUserPresence } from "@/lib/user-presence";
import { ApiError } from "@/state/api";
import { createPhoneLink, usePhoneRemoval, usePhones } from "@/state/server-data/phones";
import { lastSeen, minutesLeft } from "@/lib/pairing-time";
import { haptic } from "@/mobile/haptics";
import { joinPhones, type LinkedPhone } from "@/lib/linked-phones";
import { Card as RowsCard, LabelAction, RowSection, Rows } from "@/components/molecules/RowGroup";
import { ItemRow, NoteRow } from "@/components/molecules/Row";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { WIPE_MS } from "@/components/molecules/WipeStack";
import type { PhoneSetupController } from "./PhoneSetupFlow";
import { Badge } from "@/components/atoms/Badge";
import { Button, ButtonLink } from "@/components/atoms/Button";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";
import { friendlyError } from "@/lib/plain-error";
import { ANDROID_APP_URL } from "@/mobile/connection/phone-update";

const PHONE_ACCESS_COMMAND = "tako setup";

export function platformLabelKey(platform: string) {
  return platform === "ios" ? "settings.mobile.ios" : platform === "android" ? "settings.mobile.android" : "settings.mobile.phone";
}

export function newDeviceSince(before: readonly string[], after: readonly MobileDevice[]): MobileDevice | null {
  const known = new Set(before);
  return after.find((device) => !known.has(device.id)) ?? null;
}


type Flow = "home" | "link";

export const RENEW_BEFORE_MS = 60_000;
export const AUTO_RENEWALS = 5;

type Offer = { qr: string; expiresAt: number };

export const MINT_RETRY_MS = [1_500, 4_000] as const;

export type NoRoute = "server" | "computer";

export function noRouteFix(): NoRoute {
  return typeof window === "undefined" || !window.takoDesktop || desktopShowsOtherServer() ? "server" : "computer";
}

const phoneId = (phone: LinkedPhone) => (phone.linked?.id ?? phone.pairedHere?.id)!;

const BACK_MARK = <ChevronLeft className="rtl:-scale-x-100" />;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const retryable = (cause: unknown) => !(cause instanceof ApiError && cause.status >= 400 && cause.status < 500);

export function MobilePairingCard({ direct, thisComputer }: {
  thisComputer?: Pick<PhoneSetupController, "state" | "busy" | "act">;
  direct?: { onDone(): void };
}) {
  const known = usePhones(), devices = known.value?.devices ?? null;
  const { remove: removeLinked, notRemoved } = usePhoneRemoval();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const firstFlow = (): Flow | null => (devices ? (devices.length && !direct ? "home" : "link") : known.failed ? "link" : null);
  const [flow, setFlow] = useState(firstFlow);
  if (flow === null && firstFlow() !== null) setFlow(firstFlow);
  const linking = useRef(false);
  linking.current = flow === "link";
  const [pairedName, setPairedName] = useState<string | null>(null);
  const [ownError, setError] = useState<string | null>(null);
  const [notRemovedId, setNotRemovedId] = useState<string | null>(null);
  const hidden = known.whyFailed instanceof ApiError && known.whyFailed.status === 403;
  const error = ownError ?? (known.failed && !devices ? friendlyError(known.whyFailed, t("settings.mobile.error")) : null)
    ?? (notRemovedId && devices?.some(({ id }) => id === notRemovedId) ? notRemoved(notRemovedId) ?? null : null);
  const [unreachable, setUnreachable] = useState<NoRoute | null>(null);
  const [commandCopied, setCommandCopied] = useState(false);
  const link = useCopyFeedback(offer?.qr ?? "");
  const [now, setNow] = useState(() => Date.now());
  const generation = useRef(0);
  const renewals = useRef(0);
  const baseline = useRef<string[] | null>(null);
  const stepId = useId();
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    generation.current += 1;
    return () => { generation.current += 1; };
  }, []);

  useEffect(() => { if (known.failed && !hidden) haptic("error"); }, [known.failed, hidden]);

  useEffect(() => {
    if (!baseline.current || !devices) return;
    const added = newDeviceSince(baseline.current, devices);
    if (!added) return;
    baseline.current = null;
    setOffer(null);
    setPairedName(added.name);
    haptic("success");
  }, [devices]);

  useEffect(() => {
    if (flow === "link" && devices && !offer && !busy && pairedName === null && error === null) void create();
  }, [flow, devices]);

  useEffect(() => {
    if (!offer) return;
    const clock = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(clock);
  }, [offer]);

  useEffect(() => {
    if (!offer || flow !== "link" || pairedName !== null || renewals.current >= AUTO_RENEWALS) return;
    const epoch = generation.current;
    const timer = setTimeout(() => {
      renewals.current += 1;
      void mint().then((body) => {
        if (generation.current === epoch && linking.current) { setOffer(body); setNow(Date.now()); }
      }).catch(() => {});
    }, Math.max(0, offer.expiresAt - RENEW_BEFORE_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [offer, flow, pairedName]);

  async function create(fresh = false) {
    if (busy) return;
    if (!devices) {
      setError(null);
      await known.askAgain();
      return;
    }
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
      setUnreachable(cause instanceof ApiError && cause.body?.code === "unreachable" ? noRouteFix() : null);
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
    const companion = companionBridge();
    if (companion) {
      try {
        request.companion = (await companion.start()).endpoints;
      } catch {}
    }
    const body = await createPhoneLink(request);
    return { qr: pairingQrLink(body.link), expiresAt: body.expiresAt };
  }

  function go(to: Flow) {
    moved.current = true;
    setError(null);
    setPairedName(null);
    if (to === "home") setOffer(null);
    setFlow(to);
  }

  async function remove(phone: LinkedPhone) {
    const epoch = generation.current;
    setRemoving(phoneId(phone));
    setError(null);
    setNotRemovedId(null);
    try {
      if (phone.pairedHere) await thisComputer?.act((companion) => companion.revoke(phone.pairedHere!.id));
      if (phone.linked && !await removeLinked(phone.linked.id)) setNotRemovedId(phone.linked.id);
    } catch (cause) {
      if (generation.current === epoch) {
        setError(friendlyError(cause, t("settings.mobile.error")));
        haptic("error");
      }
    } finally {
      if (generation.current === epoch) setRemoving(null);
    }
  }

  if (hidden) return direct ? null : <RowsCard><NoteRow>{t("remote.serverPairing.chatOnly")}</NoteRow></RowsCard>;
  const expired = offer !== null && offer.expiresAt <= now;
  const linked = pairedName !== null;
  const hasPhones = (devices?.length ?? 0) > 0;
  const view = flow === null ? "loading" : flow === "link" && linked ? "done" : flow;
  const failed = error !== null && offer === null && !busy;

  const heading = (live: boolean, title: ReactNode, sub?: ReactNode, linked = false) => (
    <div className="flex flex-col items-center text-center">
      {linked && <Link size={32} className="place-mark mb-4 text-ink-secondary" />}
      <h3 id={live ? stepId : undefined} ref={live ? stepHeading : undefined} tabIndex={-1} className="m-0 text-balance text-heading font-normal tracking-[-0.02em] text-ink outline-none">{title}</h3>
      {sub && <p className="m-0 mt-1.5 max-w-[400px] text-pretty text-[14px] leading-5 text-ink-secondary">{sub}</p>}
    </div>
  );

  const qrTile = (value: string | null, label: string) => (
    <div role="img" aria-label={label} aria-busy={!value} data-phone-qr={value ?? ""} className="flex size-[256px] shrink-0 items-center justify-center rounded-[16px] bg-white p-4">
      {value ? <PairingQr value={value} size={224} level="L" includeMargin={false} bgColor="#ffffff" fgColor="#000000" shapeRendering="crispEdges" aria-hidden="true" />
        : <span className="size-[224px] animate-pulse rounded-[8px] bg-[#1b1b1f]/[0.06] motion-reduce:animate-none" />}
    </div>
  );

  const apkBadge = (
    <ButtonLink data-phone-apk="" look="primary" href={ANDROID_APP_URL} target="_blank" rel="noreferrer" aria-label={t("settings.phone.apkLabel")}>
      {t("settings.phone.apk")}
    </ButtonLink>
  );

  const backBar = (
    <div className="-ms-1.5 flex h-11 items-center">
      <Button look="quiet" data-pairing-back="" onClick={() => go("home")} icon={BACK_MARK}>{t("common.back")}</Button>
    </div>
  );

  const countdown = offer && !expired && (renewals.current < AUTO_RENEWALS
    ? t("settings.mobile.renews", { minutes: minutesLeft(offer.expiresAt - RENEW_BEFORE_MS, now) })
    : t("settings.mobile.expires", { minutes: minutesLeft(offer.expiresAt, now) }));

  const step = (n: number, title: ReactNode, end?: ReactNode) => (
    <li className="flex min-h-11 min-w-0 items-center gap-3">
      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink/[0.07] text-[12px] font-medium leading-4 text-ink">{n}</span>
      <span className="min-w-0 flex-1 text-pretty text-[14px] leading-5 text-ink">{title}</span>
      {end}
    </li>
  );

  const steps = !(failed && unreachable) && (
    <ol data-phone-steps="" className="m-0 flex w-full list-none flex-col p-0 px-2">
      {step(1, t("settings.phone.getAndroid"), apkBadge)}
      {step(2, t("settings.phone.open"))}
    </ol>
  );

  const card = (tile: ReactNode, actions: ReactNode, status: ReactNode) => (
    <div data-phone-card="" className="flex min-h-[408px] w-full flex-col items-center rounded-open-card bg-ink/[0.035] p-6">
      {failed ? failedBlock : expired ? expiredBlock : <Fragment key="code">
        {tile}
        <div className="mt-4 flex min-h-11 items-center justify-center">{actions}</div>
        <div className="mt-2 w-full">{status}</div>
      </Fragment>}
    </div>
  );

  const codeActions = <>
    <Button look="quiet" data-phone-new-code="" onClick={() => void create(true)} disabled={busy || !offer || expired}>{t("settings.mobile.newCode")}</Button>
    <Button look="quiet" data-phone-copy="" onClick={link.copy} disabled={!offer || expired}>
      <SteadyLabel words={[t("settings.mobile.copied"), t("settings.mobile.copyLink")]}>
        {t(link.state === "copied" ? "settings.mobile.copied" : link.state === "failed" ? "common.copyFailed" : "settings.mobile.copyLink")}
      </SteadyLabel>
    </Button>
  </>;

  const status = (waitingLine: string, countdownLine: ReactNode) => (
    <div role="status" className="flex flex-col items-center gap-0.5 text-center">
      <span className="flex items-center gap-2 text-label text-ink-secondary">
        <span aria-hidden="true" className="phone-link-wait inline-block size-1.5 shrink-0 rounded-full bg-ink-secondary" />{waitingLine}
      </span>
      <span className="min-h-4 text-small text-ink-tertiary">{countdownLine || " "}</span>
    </div>
  );

  const failedMark = <CircleAlert size={24} className="text-danger" />;
  const notice = (art: ReactNode, line: ReactNode, action: string, attrs: Record<string, string>, role: "alert" | "status") => (
    <div {...attrs} className="flex w-full flex-1 flex-col items-center justify-center gap-3 text-center">
      {art}
      <p role={role} className="m-0 max-w-[300px] text-pretty text-[14px] leading-5 text-ink-secondary">{line}</p>
      <Button data-phone-new-code="" onClick={() => void create(true)}>{action}</Button>
    </div>
  );
  const copyCommand = async () => { if (await copyText(PHONE_ACCESS_COMMAND) !== "failed") setCommandCopied(true); };
  const unreachableBlock = (
    <div data-pairing-unreachable="" className="flex w-full flex-1 flex-col items-center justify-center gap-3 text-center">
      {failedMark}
      <p role="alert" className="m-0 max-w-[320px] text-pretty text-[14px] leading-5 text-ink-secondary">{t("settings.phone.unreachable")}</p>
      <code className="select-all rounded-field bg-fill px-3 py-1.5 font-mono text-label text-ink">{PHONE_ACCESS_COMMAND}</code>
      <div className="flex items-center gap-2">
        <Button data-phone-access-copy="" onClick={() => void copyCommand()}>
          <SteadyLabel words={[t("settings.phone.commandCopied"), t("settings.phone.copyCommand")]}>{t(commandCopied ? "settings.phone.commandCopied" : "settings.phone.copyCommand")}</SteadyLabel>
        </Button>
        <Button look="quiet" data-phone-new-code="" onClick={() => void create(true)}>{t("settings.phone.tryAgain")}</Button>
      </div>
    </div>
  );
  const failedBlock = unreachable === "server" ? unreachableBlock
    : notice(failedMark, unreachable === "computer" ? t("settings.phone.computerUnreachable") : error, t("settings.phone.tryAgain"), { "data-pairing-failed": "" }, "alert");
  const expiredBlock = notice(<Clock size={24} className="text-ink-secondary" />, t("settings.mobile.expired"), t("settings.mobile.newCode"), { "data-phone-expired": "" }, "status");

  const column = (live: boolean, attrs: Record<string, string>, title: string, sub: ReactNode, body: ReactNode) => (
    <div {...attrs} className="mx-auto flex w-full max-w-[400px] flex-col items-center gap-6">
      {heading(live, title, sub)}
      {body}
      {steps}
    </div>
  );

  const linkCard = () => card(qrTile(offer?.qr ?? null, t("settings.mobile.qr")), codeActions, status(t("mobile.desktop.waiting"), countdown));
  const localLink = (live: boolean) => column(live, { "data-phone-link": "" }, t("settings.phone.linkAndroid"), t("settings.phone.whichSub"),
    linkCard());

  const doneStep = (live: boolean) => (
    <div role={live ? "status" : undefined} data-phone-linked="" className="flex flex-col items-center gap-6">
      {heading(live, t("mobile.desktop.linked", { name: pairedName ?? "" }), t("mobile.desktop.linkedHint"), true)}
      <Button look="primary" size="card" data-primary="" onClick={() => (direct ? direct.onDone() : go("home"))} className="w-[288px]">{t("common.done")}</Button>
    </div>
  );

  const loadingStep = <div aria-hidden="true" className="h-[300px] animate-pulse rounded-[20px] bg-ink/[0.035] motion-reduce:animate-none" />;

  const page = (at: string, live: boolean) => (
    <div className="flex w-full flex-col gap-2 pb-2">
      {at === "link" && hasPhones && backBar}
      <div className={cn("mx-auto w-full", at === "link" ? "max-w-[400px]" : "max-w-[560px]")}>
        {at === "link" ? localLink(live) : at === "done" ? doneStep(live) : loadingStep}
      </div>
    </div>
  );

  const top = view === "home" ? null : (
    <section aria-labelledby={stepId} data-phone-flow={view} className="flex w-full flex-col">
      <PhoneWipe at={view} layer={page} onSwap={() => requestAnimationFrame(() => { if (moved.current) stepHeading.current?.focus({ preventScroll: true }); })} />
    </section>
  );

  const linkedPhones = joinPhones(devices ?? [], thisComputer?.state?.devices ?? []);
  const listed = view === "home" || (!hasPhones && linkedPhones.length > 0);
  const phones = listed ? (
    <RowSection label={t("settings.phone.linkedTitle")} data-settings-block="linked-phones"
      action={view === "home" && <LabelAction data-phone-link-another="" onClick={() => { haptic("pick"); go("link"); }}>{t("mobile.desktop.linkAnother")}</LabelAction>}>
      {linkedPhones.length === 0 && <Rows><NoteRow>{t("remote.serverPairing.noDevices")}</NoteRow></Rows>}
      <div className="flex flex-col gap-2 empty:hidden">
        {linkedPhones.map((phone) => (
          <PhoneCard key={phoneId(phone)} phone={phone} thisComputer={thisComputer} removing={removing === phoneId(phone)} anyRemoving={removing !== null} onRemove={() => void remove(phone)} />
        ))}
      </div>
      {view === "home" && error && <p role="alert" className="m-0 px-3.5 max-sm:px-4 text-label text-danger">{error}</p>}
    </RowSection>
  ) : null;

  const styles = (
  <style>{`
    @keyframes phone-link-wait { 0%, 100% { opacity: 1; } 50% { opacity: .3; } }
    .phone-link-wait { animation: phone-link-wait 1.6s ease-in-out infinite; }
    @media (prefers-reduced-motion: reduce) { .phone-link-wait { animation-play-state: paused; } }
    [data-reduced-motion="true"] .phone-link-wait { animation-play-state: paused; }
    .phone-wipe { display: grid; }
    .phone-wipe[data-wiping] { overflow: clip; }
    .phone-wipe-layer { position: relative; z-index: 0; grid-area: 1 / 1; min-width: 0; animation-duration: ${WIPE_MS}ms; animation-timing-function: var(--tako-ease-out); }
    .phone-wipe-layer[data-wipe-out] { pointer-events: none; animation-fill-mode: forwards; }
    .phone-wipe-layer[data-wipe] { animation-duration: 150ms; }
    .phone-wipe-layer[data-wipe]:not([data-wipe-out]) { z-index: 1; animation-name: tako-fade-in; }
    .phone-wipe-layer[data-wipe-out] { animation-name: tako-fade-out; }
  `}</style>
  );
  const directView = () => {
    if (view === "done") return doneStep(true);
    if (flow !== "link") return loadingStep;
    return (
      <div data-phone-link="" data-phone-direct="" className="flex w-full flex-col">
        <p className="m-0 mb-3 px-2.5 text-pretty text-label tracking-[-0.08px] text-ink/68 drawer:px-1 drawer:text-lead">{t("settings.phone.whichSub")}</p>
        {linkCard()}
        {steps && <div className="mt-4">{steps}</div>}
      </div>
    );
  };

  if (direct) return <>{styles}{directView()}</>;
  return (
    <>
      {styles}
      {top}
      {phones}
    </>
  );
}

function PhoneWipe({ at, layer, onSwap }: { at: string; layer: (at: string, live: boolean) => ReactNode; onSwap: () => void }) {
  const [shown, setShown] = useState(at);
  const [wipe, setWipe] = useState<{ from: string; id: number } | null>(null);
  if (at !== shown) {
    setShown(at);
    setWipe({ from: shown, id: (wipe?.id ?? 0) + 1 });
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
      <div className="phone-wipe-layer" data-wipe={wipe ? "" : undefined}>{layer(at, true)}</div>
      {wipe && (
        <div key={`out:${wipe.id}`} aria-hidden="true" inert className="phone-wipe-layer" data-wipe="" data-wipe-out=""
          onAnimationEnd={(event) => { if (event.target === event.currentTarget) setWipe((current) => (current?.id === wipe.id ? null : current)); }}>
          {layer(wipe.from, false)}
        </div>
      )}
    </div>
  );
}

function PhoneCard({ phone, thisComputer, removing, anyRemoving, onRemove }: {
  phone: LinkedPhone;
  thisComputer?: Pick<PhoneSetupController, "busy" | "act">;
  removing: boolean;
  anyRemoving: boolean;
  onRemove: () => void;
}) {
  const { name, linked, pairedHere } = phone;
  const now = useRelativeNow();
  const busy = anyRemoving || thisComputer?.busy === true;
  return (
    <Rows>
      <ItemRow icon={Smartphone} title={name} hint={t("settings.mobile.seen", { when: lastSeen(phone.lastSeenAt, now) })}>
        {linked && <Badge>{t(platformLabelKey(linked.platform))}</Badge>}
        <Button size="row" onClick={onRemove} busy={removing} disabled={busy} aria-label={t("mobile.desktop.removePhone", { name })}>{t("settings.mobile.remove")}</Button>
      </ItemRow>
      {pairedHere && thisComputer && <>
        <SwitchRow icon={Laptop} title={t("settings.w6.phone.computerView")} label={t("remote.devices.viewAria", { name })} checked={pairedHere.cloudDesktopAccess} disabled={busy}
          onChange={() => thisComputer.act((companion) => companion.cloudDesktop(pairedHere.id, !pairedHere.cloudDesktopAccess))} />
        <SwitchRow icon={Globe} title={t("settings.w6.phone.browserControl")} label={t("remote.devices.browserAria", { name })} checked={pairedHere.browserControlAccess === true} disabled={busy}
          onChange={() => thisComputer.act((companion) => companion.browserControl(pairedHere.id, !pairedHere.browserControlAccess))} />
      </>}
    </Rows>
  );
}
