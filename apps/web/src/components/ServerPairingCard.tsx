import { useEffect, useState, type ReactNode } from "react";
import { useRereadOn } from "@/lib/list-changes";
import { requireUserPresence } from "@/lib/user-presence";
import { Globe, Shield } from "../icons";

import { t } from "@/lib/i18n";
import { copyText, type CopyFeedback } from "@/lib/copy-text";
import { api, ApiError } from "@/state/store";
import { isOwnerOrAdmin, readSessionState, type SessionState } from "../lib/session";
import { lastSeen, minutesLeft } from "../lib/pairing-time";
import { SettingsSelect } from "./SettingsSelect";
import { Card as RowsCard, ItemRow, NoteRow } from "./ListRows";
import { friendlyError } from "@/lib/plain-error";

interface PairingOffer {
  id: string;
  code: string;
  expiresAt: number;
  url: string | null;
  hint: string | null;
}

interface PairedDevice {
  id: string;
  label: string;
  scopes: string[];
  lastSeenAt: number;
  expiresAt: number;
}

/**
 * Security: only the owner on its own machine or an admin session may pair; a chat-only session must not even see the
 * offer.
 */
export function canPairDevices(state: SessionState | null): boolean {
  return isOwnerOrAdmin(state);
}

export function ServerPairingCard({ connect }: { connect: ReactNode }) {
  const [session, setSession] = useState<SessionState | null>(null);
  const [scope, setScope] = useState<"admin" | "client">("admin");
  const [offer, setOffer] = useState<PairingOffer | null>(null);
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<CopyFeedback>("idle");
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [signingOut, setSigningOut] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  async function loadDevices() {
    try {
      const body = await api("/api/auth/sessions");
      setDevices(Array.isArray(body?.sessions) ? body.sessions : []);
      setCurrent(typeof body?.current === "string" ? body.current : null);
      setSessionError(null);
    } catch (e) {
      setSessionError(t("remote.serverPairing.error", { error: friendlyError(e) }));
    }
  }

  useEffect(() => {
    void readSessionState().then((state) => {
      setSession(state);
      if (canPairDevices(state)) void loadDevices();
    });
  }, []);

  useRereadOn(["sign-ins"], () => { if (canPairDevices(session)) void loadDevices(); });

  useEffect(() => {
    if (!offer) return;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [offer]);

  if (!canPairDevices(session)) {
    return (
      <div data-settings-elsewhere="" className="flex flex-col gap-5">
        <p className="m-0 px-2.5 text-[13px] leading-[18px] text-ink-secondary">{t("settings.elsewhere.intro")}</p>
        {connect}
      </div>
    );
  }
  const expired = offer ? offer.expiresAt <= now : false;

  async function create() {
    setBusy(true);
    setError(null);
    setCopied("idle");
    try {
      if (!(await requireUserPresence())) return;
      const body: PairingOffer = await api("/api/auth/pairing", { method: "POST", body: JSON.stringify({ scopes: scope === "admin" ? ["admin", "client"] : ["client"] }) });
      setOffer(body);
      setNow(Date.now());
    } catch (e) {
      setError(t("remote.serverPairing.error", { error: friendlyError(e) }));
    } finally {
      setBusy(false);
    }
  }

  async function signOut(id: string) {
    if (signingOut !== null) return;
    setSigningOut(id);
    setSessionError(null);
    let failed: unknown = null;
    try {
      await api(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) failed = e;
    }
    try {
      if (failed) {
        setSessionError(t("remote.serverPairing.error", { error: friendlyError(failed) }));
      } else {
        setDevices((currentDevices) => currentDevices.filter((device) => device.id !== id));
        await loadDevices();
      }
    } finally {
      setSigningOut(null);
    }
  }

  const scopeName = (device: PairedDevice) => t(device.scopes.includes("admin") ? "remote.serverPairing.scope.admin" : "remote.serverPairing.scope.client");

  const live = offer && !expired ? offer : null;
  const copyCode = async () => {
    if (!live) return;
    const result = await copyText(live.url ?? live.code);
    if (result !== "empty") setCopied(result);
  };
  return (
    <div data-settings-elsewhere="" className="flex flex-col gap-5">
      <p className="m-0 px-2.5 text-[13px] leading-[18px] text-ink-secondary">{t("settings.elsewhere.intro")}</p>
      <RowsCard label={t("settings.elsewhere.code")} data-settings-block="pair-code">
        <div data-pairing-offer={live ? "" : undefined} className="flex flex-col items-start gap-2 px-2.5 py-2">
          {live && <code aria-label={t("settings.w6.pairing.code")} className="select-all whitespace-nowrap font-mono text-[22px] leading-8 tracking-[0.1em] text-ink">{live.code}</code>}
          <p className="m-0 text-[13px] leading-[18px] text-ink-secondary">
            {live ? t(live.url ? "settings.elsewhere.codeLive" : "remote.serverPairing.expires", { minutes: minutesLeft(live.expiresAt, now) }) : expired ? t("remote.serverPairing.expired") : t("settings.elsewhere.codeHint")}
          </p>
          {live && !live.url && <p data-pairing-no-address="" className="m-0 text-[13px] leading-[18px] text-ink-secondary [text-wrap:pretty]">{t("settings.elsewhere.noAddress")}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {live && (
              <button type="button" data-pairing-copy="" className="ui-button ui-button-primary" onClick={() => void copyCode()}>
                {t(copied === "copied" ? "remote.serverPairing.copied" : copied === "failed" ? "common.copyFailed" : "settings.elsewhere.copy")}
              </button>
            )}
            <button type="button" onClick={() => void create()} disabled={busy} className={live ? "ui-button" : "ui-button ui-button-primary"}>
              {busy ? t("remote.serverPairing.creating") : offer ? t("settings.mobile.newCode") : t("settings.simple.computer.createCode")}
            </button>
          </div>
          {error ? <p role="alert" className="m-0 text-[13px] leading-[18px] text-danger">{error}</p> : null}
        </div>
        <ItemRow icon={Shield} title={t("settings.s2.pairing.access")} hint={t("settings.mobile.accessHint")}>
          <SettingsSelect data-settings-select="pairing-scope" value={scope} aria-label={t("settings.s2.pairing.access")}
            options={[{ value: "admin", label: t("remote.serverPairing.scope.admin") }, { value: "client", label: t("remote.serverPairing.scope.client") }]}
            onChange={(event) => setScope(event.target.value === "client" ? "client" : "admin")} />
        </ItemRow>
      </RowsCard>
      {connect}
      {(devices.length > 0 || sessionError) && (
        <RowsCard label={t("remote.serverPairing.signedInDevices")} data-settings-block="paired-sessions">
          {devices.map((device) => (
            <ItemRow key={device.id} icon={Globe} title={device.label}
              hint={`${scopeName(device)} · ${t("remote.serverPairing.seen", { when: lastSeen(device.lastSeenAt, now) })}${device.id === current ? ` · ${t("remote.serverPairing.thisBrowser")}` : ""}`}>
              {device.id === current ? null : (
                <button type="button" disabled={signingOut !== null} onClick={() => void signOut(device.id)} className="ui-button">{t("remote.serverPairing.signOut")}</button>
              )}
            </ItemRow>
          ))}
          {sessionError ? <NoteRow tone="danger">{sessionError}</NoteRow> : null}
        </RowsCard>
      )}
    </div>
  );
}
