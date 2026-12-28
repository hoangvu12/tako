import { useEffect, useState } from "react";
import { requireUserPresence } from "@/lib/user-presence";
import { Globe, Shield } from "@/icons";

import { t } from "@/lib/i18n";
import { copyText, type CopyFeedback } from "@/lib/copy-text";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { createSignInCode, usePublicAddress, useSignedInBrowsers, useSignOut, type SignedInBrowser, type SignInCode } from "@/state/server-data/signed-in-browsers";
import { lastSeen, minutesLeft } from "@/lib/pairing-time";
import { PageIntro } from "@/components/molecules/SettingsPrimitives";
import { SettingsSelect } from "@/components/atoms/SettingsSelect";
import { Card as RowsCard, ItemRow } from "@/components/molecules/ListRows";
import { ListNotRefreshed, UntilListed } from "@/components/molecules/UntilListed";
import { friendlyError } from "@/lib/plain-error";
import { isLoopbackHost } from "../../../../../../packages/shared/logins";

export function ServerPairingCard() {
  const mayPair = useOwnerOrAdmin();
  const listed = useSignedInBrowsers(mayPair === true), address = usePublicAddress(mayPair === true);
  const { signOut, isSigningOut, notSignedOut } = useSignOut();
  const [scope, setScope] = useState<"admin" | "client">("admin");
  const [offer, setOffer] = useState<SignInCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<CopyFeedback>("idle");
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!offer) return;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [offer]);

  if (mayPair === null || (mayPair && !address.value && !address.failed)) return null;
  const base = address.value?.publicUrl ?? location.origin;
  const onlyHere = isLoopbackHost(new URL(base).hostname);
  const intro = <PageIntro>{t(onlyHere ? "settings.elsewhere.introHere" : "settings.elsewhere.intro")}</PageIntro>;
  // Security: only the owner on its own machine or an admin session may pair; a chat-only session must not even see the offer.
  if (!mayPair) {
    return (
      <div data-settings-elsewhere="" className="flex flex-col gap-5">
        {intro}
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
      setOffer(await createSignInCode(scope === "admin" ? ["admin", "client"] : ["client"]));
      setNow(Date.now());
    } catch (e) {
      setError(t("remote.serverPairing.error", { error: friendlyError(e) }));
    } finally {
      setBusy(false);
    }
  }

  const devices = listed.value?.sessions ?? [], current = listed.value?.current;
  const isLocked = devices.some(({ id }) => isSigningOut(id));
  const scopeName = (device: SignedInBrowser) => t(device.scopes.includes("admin") ? "remote.serverPairing.scope.admin" : "remote.serverPairing.scope.client");

  const live = offer && !expired ? offer : null;
  const copyCode = async () => {
    if (!live) return;
    const result = await copyText(`${base}/pair#code=${live.code}`);
    if (result !== "empty") setCopied(result);
  };
  return (
    <div data-settings-elsewhere="" className="flex flex-col gap-5">
      {intro}
      <RowsCard label={t("settings.elsewhere.code")} data-settings-block="pair-code">
        <div data-pairing-offer={live ? "" : undefined} className="flex flex-col items-start gap-2 px-2.5 py-2">
          {live && <code aria-label={t("settings.w6.pairing.code")} className="select-all whitespace-nowrap font-mono text-[22px] leading-8 tracking-[0.1em] text-ink">{live.code}</code>}
          <p className="m-0 text-[13px] leading-[18px] text-ink-secondary">
            {live ? t(onlyHere ? "settings.elsewhere.codeLiveHere" : "settings.elsewhere.codeLive", { minutes: minutesLeft(live.expiresAt, now) })
              : expired ? t("remote.serverPairing.expired") : t(onlyHere ? "settings.elsewhere.codeHintHere" : "settings.elsewhere.codeHint")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {live && (
              <button type="button" data-pairing-copy="" className="ui-button ui-button-primary" onClick={() => void copyCode()}>
                {t(copied === "copied" ? "remote.serverPairing.copied" : copied === "failed" ? "common.copyFailed" : "settings.mobile.copyLink")}
              </button>
            )}
            <button type="button" onClick={() => void create()} disabled={busy} className={live ? "ui-button" : "ui-button ui-button-primary"}>
              {busy ? t("remote.serverPairing.creating") : offer ? t("settings.mobile.newCode") : t("settings.simple.computer.createCode")}
            </button>
          </div>
          {error ? <p role="alert" className="m-0 text-[13px] leading-[18px] text-danger">{error}</p> : null}
        </div>
        <ItemRow icon={Shield} title={t("settings.s2.pairing.access")} hint={t("settings.elsewhere.accessHint")}>
          <SettingsSelect data-settings-select="pairing-scope" value={scope} aria-label={t("settings.s2.pairing.access")}
            options={[{ value: "admin", label: t("remote.serverPairing.scope.admin") }, { value: "client", label: t("remote.serverPairing.scope.client") }]}
            onChange={(event) => setScope(event.target.value === "client" ? "client" : "admin")} />
        </ItemRow>
      </RowsCard>
      {(devices.length > 0 || listed.failed) && (
        <RowsCard label={t("remote.serverPairing.signedInDevices")} data-settings-block="paired-sessions" action={<ListNotRefreshed of={listed} />}>
          {!listed.value && <UntilListed of={listed} />}
          {devices.map((device) => (
            <ItemRow key={device.id} icon={Globe} title={device.label}
              hint={notSignedOut(device.id) ? <span role="alert" className="text-danger">{t("remote.serverPairing.error", { error: notSignedOut(device.id)! })}</span> : `${scopeName(device)} · ${t("remote.serverPairing.seen", { when: lastSeen(device.lastSeenAt, now) })}${device.id === current ? ` · ${t("remote.serverPairing.thisBrowser")}` : ""}`}>
              {device.id === current ? null : (
                <button type="button" disabled={isLocked} onClick={() => void signOut(device.id)} className="ui-button">{t("remote.serverPairing.signOut")}</button>
              )}
            </ItemRow>
          ))}
        </RowsCard>
      )}
    </div>
  );
}
