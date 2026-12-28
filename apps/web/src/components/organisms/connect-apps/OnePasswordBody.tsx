import { useState } from "react";

import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { onePasswordSummary } from "@/lib/one-password-summary";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { useOnePasswordSaves } from "@/state/server-data/logins";
import type { OnePasswordStatus } from "../../../../../../packages/shared/logins";
import { Button } from "@/components/atoms/Button";
import { PasswordField } from "@/components/atoms/PasswordField";
import { LoadFailed } from "@/components/molecules/LoadFailed";
import { NavRow, NoteRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { AccountRow } from "./AccountRow";
import { Fields, FormField, RowForm, SubmitRow } from "./form-parts";

export function OnePasswordBody({ status, failed, onRetry, onManage }: {
  status: OnePasswordStatus | null;
  failed: boolean;
  onRetry: () => void;
  onManage: () => void;
}) {
  const { connect, refresh, disconnect } = useOnePasswordSaves();
  const elsewhere = useOtherDevice() !== null;
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"connect" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (kind: NonNullable<typeof busy>, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      await work();
      if (kind === "connect") setToken("");
    } catch (cause) {
      setError(friendlyError(cause, t("settings.logins.onePassword.error")));
    } finally {
      setBusy(null);
    }
  };

  if (status === null) return <Card data-onepassword="">{failed ? <LoadFailed askAgain={onRetry} /> : <NoteRow aria-busy="true">{t("common.checking")}</NoteRow>}</Card>;
  if (status.connected) {
    return (
      <Card label={t("connectApps.accounts")} data-onepassword="">
        <AccountRow name="1Password" hint={onePasswordSummary(status)} error={error ?? status.error} busy={busy !== null}
          leaving={t("settings.logins.onePassword.disconnectBody")} disconnectLabel={t("tokenApps.disconnect", { name: "1Password" })} onDisconnect={disconnect}>
          <Button size="row" busy={busy === "refresh"} busyLabel={t("common.checking")} disabled={busy !== null} onClick={() => void run("refresh", refresh)}>{t("settings.logins.onePassword.refresh")}</Button>
        </AccountRow>
        {!phoneApp() && !elsewhere && <NavRow title={t("connectApps.onePassword.manage")} onClick={onManage} />}
      </Card>
    );
  }
  if (phoneApp()) return <Card data-onepassword=""><NoteRow>{t("connectApps.key.onComputer", { name: "1Password" })}</NoteRow></Card>;
  return (
    <Card data-onepassword="">
      <RowForm onSubmit={() => {
        const typed = token.trim();
        if (typed) void run("connect", () => connect(typed));
        else setError(t("connectApps.field.required", { field: t("settings.logins.onePassword.token") }));
      }}>
        <Fields>
          <FormField label={t("settings.logins.onePassword.token")} help={t("settings.logins.onePassword.guide")}>
            {(control) => <PasswordField {...control} wrong={error !== null} name="onePasswordToken" autoComplete="off" showLabel={t("automations.address.revealSecret")} maxLength={8192} value={token} disabled={busy !== null} onValueChange={setToken} />}
          </FormField>
        </Fields>
        <SubmitRow problem={error} busy={busy !== null} busyHint={t("tokenApps.checking")} label={t("connectors.action.connect")} />
      </RowForm>
    </Card>
  );
}
