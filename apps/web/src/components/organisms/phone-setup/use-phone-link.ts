import { useEffect, useRef, useState } from "react";

import { pairingQrLink, type MobileDevice, type MobilePairingRequest } from "../../../../../../packages/shared/mobile-link";
import { companionBridge } from "@/lib/companion-bridge";
import { t } from "@/lib/i18n";
import { desktopShowsOtherServer } from "@/lib/other-server";
import { minutesLeft } from "@/lib/pairing-time";
import { friendlyError } from "@/lib/plain-error";
import { requireUserPresence } from "@/lib/user-presence";
import { haptic } from "@/mobile/haptics";
import { ApiError } from "@/state/api";
import { createPhoneLink, type usePhones } from "@/state/server-data/phones";

export const RENEW_BEFORE_MS = 60_000;
export const AUTO_RENEWALS = 5;
export const MINT_RETRY_MS = [1_500, 4_000] as const;

type PhoneCode = { qr: string; expiresAt: number };
type NoRoute = "server" | "computer";

export function noRouteFix(): NoRoute {
  return typeof window === "undefined" || !window.takoDesktop || desktopShowsOtherServer() ? "server" : "computer";
}

export function newDeviceSince(before: readonly string[], after: readonly MobileDevice[]): MobileDevice | null {
  const known = new Set(before);
  return after.find((device) => !known.has(device.id)) ?? null;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const retryable = (cause: unknown) => !(cause instanceof ApiError && cause.status >= 400 && cause.status < 500);

async function makeCode(): Promise<PhoneCode> {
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

async function makeCodeWithRetries(stillWanted: () => boolean): Promise<PhoneCode | null> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await makeCode();
    } catch (cause) {
      const wait = MINT_RETRY_MS[attempt];
      if (wait === undefined || !retryable(cause)) throw cause;
      await pause(wait);
      if (!stillWanted()) return null;
    }
  }
}

export function usePhoneLink({ value, askAgain }: Pick<ReturnType<typeof usePhones>, "value" | "askAgain">, wanted: boolean) {
  const devices = value?.devices ?? null;
  const [code, setCode] = useState<PhoneCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreachable, setUnreachable] = useState<NoRoute | null>(null);
  const [linkedName, setLinkedName] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const wantedNow = useRef(wanted);
  wantedNow.current = wanted;
  const generation = useRef(0);
  const renewals = useRef(0);
  const phonesBefore = useRef<string[] | null>(null);

  useEffect(() => {
    generation.current += 1;
    return () => { generation.current += 1; };
  }, []);

  useEffect(() => {
    if (!phonesBefore.current || !devices) return;
    const added = newDeviceSince(phonesBefore.current, devices);
    if (!added) return;
    phonesBefore.current = null;
    setCode(null);
    setLinkedName(added.name);
    haptic("success");
  }, [devices]);

  useEffect(() => {
    if (wanted && devices && !code && !busy && linkedName === null && error === null) void make();
  }, [wanted, devices]);

  useEffect(() => {
    if (!code) return;
    const clock = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(clock);
  }, [code]);

  useEffect(() => {
    if (!code || !wanted || linkedName !== null || renewals.current >= AUTO_RENEWALS) return;
    const started = generation.current;
    const timer = setTimeout(() => {
      renewals.current += 1;
      void makeCode().then((next) => {
        if (generation.current === started && wantedNow.current) { setCode(next); setNow(Date.now()); }
      }).catch(() => {});
    }, Math.max(0, code.expiresAt - RENEW_BEFORE_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [code, wanted, linkedName]);

  async function make() {
    if (busy) return;
    setError(null);
    if (!devices) {
      await askAgain();
      return;
    }
    const started = generation.current;
    const stillWanted = () => generation.current === started;
    setBusy(true);
    setLinkedName(null);
    setCode(null);
    phonesBefore.current = null;
    renewals.current = 0;
    try {
      if (!(await requireUserPresence())) {
        if (stillWanted()) setError(t("settings.phone.notConfirmed"));
        return;
      }
      if (!stillWanted()) return;
      const next = await makeCodeWithRetries(stillWanted);
      if (!next || !stillWanted()) return;
      phonesBefore.current = devices.map((device) => device.id);
      setCode(next);
      setNow(Date.now());
    } catch (cause) {
      if (!stillWanted()) return;
      setUnreachable(cause instanceof ApiError && cause.body?.code === "unreachable" ? noRouteFix() : null);
      setError(friendlyError(cause, t("settings.mobile.error")));
      haptic("error");
    } finally {
      if (stillWanted()) setBusy(false);
    }
  }

  const expired = code !== null && code.expiresAt <= now;
  return {
    qr: code?.qr ?? null,
    busy,
    error,
    unreachable,
    linkedName,
    expired,
    timeLeft: code && !expired && (renewals.current < AUTO_RENEWALS
      ? t("settings.mobile.renews", { minutes: minutesLeft(code.expiresAt - RENEW_BEFORE_MS, now) })
      : t("settings.mobile.expires", { minutes: minutesLeft(code.expiresAt, now) })),
    make,
    startOver() { setError(null); setLinkedName(null); },
    dropCode() { setCode(null); },
  };
}

export type PhoneLink = ReturnType<typeof usePhoneLink>;
