import { useState } from "react";

import { t } from "@/lib/i18n";
import { connectOnePassword, disconnectOnePassword, refreshOnePassword } from "@/lib/logins";
import { useDeviceApi, useOtherDevice } from "@/lib/other-device";
import { onePasswordSummary } from "@/lib/one-password-summary";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import type { OnePasswordStatus } from "../../../../../packages/shared/logins";
import { LinkRow, Pill } from "./AppRow";
import { AccountRow, FormField, Note, SubmitRow } from "./detail-kit";
import { Group } from "./window-parts";

export function OnePasswordBody({ status, failed, onRetry, onChange, onManage }: {
  status: OnePasswordStatus | null;
  failed: boolean;
  onRetry: () => void;
  onChange: (status: OnePasswordStatus) => void;
  onManage: () => void;
}) {
  const request = useDeviceApi();
  const elsewhere = useOtherDevice() !== null;
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"connect" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (kind: NonNullable<typeof busy>, work: () => Promise<OnePasswordStatus>) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      onChange(await work());
      if (kind === "connect") setToken("");
    } catch (cause) {
      setError(friendlyError(cause, t("settings.logins.onePassword.error")));
    } finally {
      setBusy(null);
    }
  };

  if (status === null) {
    return (
      <Group data-onepassword="">
        {failed
          ? <><Note tone="danger">{t("common.loadFailed")}</Note><div className="ca-row" data-one=""><Pill label={t("common.tryAgain")} onClick={onRetry} /></div></>
          : <Note>{t("common.checking")}</Note>}
      </Group>
    );
  }
  if (status.connected) {
    const problem = error ?? status.error;
    return (
      <Group title={t("connectApps.accounts")} data-onepassword="">
        <AccountRow name="1Password" hint={problem ?? onePasswordSummary(status)} tone={problem ? "danger" : undefined} busy={busy !== null}
          leaving={t("settings.logins.onePassword.disconnectBody")} disconnectLabel={t("tokenApps.disconnect", { name: "1Password" })} onDisconnect={() => disconnectOnePassword(request).then(onChange)}>
          <Pill label={busy === "refresh" ? t("common.checking") : t("settings.logins.onePassword.refresh")} widthReservedFor={[t("common.checking"), t("settings.logins.onePassword.refresh")]} disabled={busy !== null} onClick={() => void run("refresh", () => refreshOnePassword(request))} />
        </AccountRow>
        {!phoneApp() && !elsewhere && <LinkRow label={t("connectApps.onePassword.manage")} onOpen={onManage} />}
      </Group>
    );
  }
  if (phoneApp()) return <Group data-onepassword=""><Note>{t("connectApps.key.onComputer", { name: "1Password" })}</Note></Group>;
  return (
    <Group data-onepassword="">
      <form onSubmit={(event) => {
        event.preventDefault();
        const typed = token.trim();
        if (typed) void run("connect", () => connectOnePassword(typed, request));
        else setError(t("connectApps.field.required", { field: t("settings.logins.onePassword.token") }));
      }}>
        <div className="ca-form">
          <FormField label={t("settings.logins.onePassword.token")} help={t("settings.logins.onePassword.guide")} name="onePasswordToken" type="password" maxLength={8192}
            value={token} disabled={busy !== null} onChange={(event) => setToken(event.target.value)} />
        </div>
        <SubmitRow problem={error} busy={busy !== null} busyHint={t("tokenApps.checking")} label={t("connectors.action.connect")} />
      </form>
    </Group>
  );
}
