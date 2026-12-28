import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, Link } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { joinPhones, type LinkedPhone } from "@/lib/linked-phones";
import { friendlyError } from "@/lib/plain-error";
import { haptic } from "@/mobile/haptics";
import { ApiError } from "@/state/api";
import { usePhoneRemoval, usePhones } from "@/state/server-data/phones";
import { Button } from "@/components/atoms/Button";
import { NoteRow } from "@/components/molecules/Row";
import { Card as RowsCard, LabelAction, RowSection, Rows } from "@/components/molecules/RowGroup";
import { PhoneCard } from "./PhoneCard";
import { PhoneCodeCard, PhoneSteps, phoneWordsCls } from "./PhoneCodeCard";
import { PhoneWipe } from "./PhoneWipe";
import { usePhoneLink } from "./use-phone-link";
import type { PhoneSetupController } from "./use-phone-setup";

const BACK_ARROW = <ChevronLeft className="rtl:-scale-x-100" />;

type Flow = "home" | "link";

const phoneId = (phone: LinkedPhone) => (phone.linked?.id ?? phone.pairedHere?.id)!;

const LOADING = <div aria-hidden="true" className="h-[300px] animate-pulse rounded-[20px] bg-ink/[0.035] motion-reduce:animate-none" />;

export function MobilePairingCard({ direct, thisComputer }: {
  thisComputer?: Pick<PhoneSetupController, "state" | "busy" | "act">;
  direct?: { onDone(): void };
}) {
  const known = usePhones(), devices = known.value?.devices ?? null;
  const { remove: removeLinked, notRemoved } = usePhoneRemoval();
  const firstFlow = (): Flow | null => (devices ? (devices.length && !direct ? "home" : "link") : known.failed ? "link" : null);
  const [flow, setFlow] = useState(firstFlow);
  if (flow === null && firstFlow() !== null) setFlow(firstFlow);
  const link = usePhoneLink(known, flow === "link");
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [notRemovedId, setNotRemovedId] = useState<string | null>(null);
  const hidden = known.whyFailed instanceof ApiError && known.whyFailed.status === 403;
  const phonesError = known.failed && !devices ? friendlyError(known.whyFailed, t("settings.mobile.error")) : null;
  const linkError = link.qr || link.busy ? null : link.error ?? phonesError;
  const homeError = removeError ?? (notRemovedId && devices?.some(({ id }) => id === notRemovedId) ? notRemoved(notRemovedId) ?? null : null);
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => { if (known.failed && !hidden) haptic("error"); }, [known.failed, hidden]);

  function go(to: Flow) {
    moved.current = true;
    link.startOver();
    if (to === "home") link.dropCode();
    setFlow(to);
  }

  async function remove(phone: LinkedPhone) {
    setRemoving(phoneId(phone));
    setRemoveError(null);
    setNotRemovedId(null);
    try {
      if (phone.pairedHere) await thisComputer?.act((companion) => companion.revoke(phone.pairedHere!.id));
      if (phone.linked && !await removeLinked(phone.linked.id)) setNotRemovedId(phone.linked.id);
    } catch (cause) {
      setRemoveError(friendlyError(cause, t("settings.mobile.error")));
      haptic("error");
    } finally {
      setRemoving(null);
    }
  }

  if (hidden) return direct ? null : <RowsCard><NoteRow>{t("remote.serverPairing.chatOnly")}</NoteRow></RowsCard>;

  const hasPhones = (devices?.length ?? 0) > 0;
  const view = flow === null ? "loading" : flow === "link" && link.linkedName !== null ? "done" : flow;
  const steps = !(linkError && link.unreachable) && <PhoneSteps />;

  const head = (live: boolean, title: string, sub: string, art?: ReactNode) => (
    <div className="flex flex-col items-center text-center">
      {art}
      <h3 id={live ? headingId : undefined} ref={live ? heading : undefined} tabIndex={-1} className="m-0 text-balance text-heading font-normal tracking-[-0.02em] text-ink outline-none">{title}</h3>
      <p className={cn(phoneWordsCls, "m-0 mt-1.5 max-w-[400px] text-pretty text-ink-secondary")}>{sub}</p>
    </div>
  );
  const linkStep = (live: boolean) => (
    <div data-phone-link="" className="mx-auto flex w-full max-w-[400px] flex-col items-center gap-6">
      {head(live, t("settings.phone.linkAndroid"), t("settings.phone.whichSub"))}
      <PhoneCodeCard link={link} error={linkError} />
      {steps}
    </div>
  );
  const doneStep = (live: boolean) => (
    <div role={live ? "status" : undefined} data-phone-linked="" className="flex flex-col items-center gap-6">
      {head(live, t("mobile.desktop.linked", { name: link.linkedName ?? "" }), t("mobile.desktop.linkedHint"), <Link size={32} className="place-mark mb-4 text-ink-secondary" />)}
      <Button look="primary" size="card" data-primary="" onClick={() => (direct ? direct.onDone() : go("home"))} className="w-[288px]">{t("common.done")}</Button>
    </div>
  );

  if (direct) {
    if (view === "done") return doneStep(true);
    if (flow !== "link") return LOADING;
    return (
      <div data-phone-link="" data-phone-direct="" className="flex w-full flex-col">
        <p className="m-0 mb-3 px-2.5 text-pretty text-label tracking-[-0.08px] text-ink/68 drawer:px-1 drawer:text-lead">{t("settings.phone.whichSub")}</p>
        <PhoneCodeCard link={link} error={linkError} />
        {steps && <div className="mt-4">{steps}</div>}
      </div>
    );
  }

  const page = (at: string, live: boolean) => (
    <div className="flex w-full flex-col gap-2 pb-2">
      {at === "link" && hasPhones && (
        <div className="-ms-1.5 flex h-11 items-center">
          <Button look="quiet" data-pairing-back="" onClick={() => go("home")} icon={BACK_ARROW}>{t("common.back")}</Button>
        </div>
      )}
      <div className={cn("mx-auto w-full", at === "link" ? "max-w-[400px]" : "max-w-[560px]")}>
        {at === "link" ? linkStep(live) : at === "done" ? doneStep(live) : LOADING}
      </div>
    </div>
  );
  const phones = joinPhones(devices ?? [], thisComputer?.state?.devices ?? []);
  return (
    <>
      {view !== "home" && (
        <section aria-labelledby={headingId} data-phone-flow={view} className="flex w-full flex-col">
          <PhoneWipe at={view} layer={page} onSwap={() => requestAnimationFrame(() => { if (moved.current) heading.current?.focus({ preventScroll: true }); })} />
        </section>
      )}
      {(view === "home" || (!hasPhones && phones.length > 0)) && (
        <RowSection label={t("settings.phone.linkedTitle")} data-settings-block="linked-phones"
          action={view === "home" && <LabelAction data-phone-link-another="" onClick={() => { haptic("pick"); go("link"); }}>{t("mobile.desktop.linkAnother")}</LabelAction>}>
          {phones.length === 0 && <Rows><NoteRow>{t("remote.serverPairing.noDevices")}</NoteRow></Rows>}
          <div className="flex flex-col gap-2 empty:hidden">
            {phones.map((phone) => (
              <PhoneCard key={phoneId(phone)} phone={phone} thisComputer={thisComputer} removing={removing === phoneId(phone)} anyRemoving={removing !== null} onRemove={() => void remove(phone)} />
            ))}
          </div>
          {view === "home" && homeError && <p role="alert" className="m-0 px-3.5 max-sm:px-4 text-label text-danger">{homeError}</p>}
        </RowSection>
      )}
    </>
  );
}
