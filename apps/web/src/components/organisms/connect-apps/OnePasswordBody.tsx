import { useState } from "react";

import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { onePasswordSummary } from "@/lib/one-password-summary";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { useOnePasswordSaves } from "@/state/server-data/logins";
import type { OnePasswordStatus } from "../../../../../../packages/shared/logins";
import { LinkRow } from "./AppRow";
import { AccountRow, FormField, Note, SubmitRow } from "./detail-kit";
import { Group } from "./window-parts";
import { Button } from "@/components/atoms/Button";
import { PasswordField } from "@/components/atoms/PasswordField";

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

  if (status === null) {
    return (
      <Group data-onepassword="">
        {failed
          ? <><Note tone="danger">{t("common.loadFailed")}</Note><div className="ca-row" data-one=""><Button size="row" onClick={onRetry}>{t("common.tryAgain")}</Button></div></>
          : <Note>{t("common.checking")}</Note>}
      </Group>
    );
  }
  if (status.connected) {
    const problem = error ?? status.error;
    return (
      <Group title={t("connectApps.accounts")} data-onepassword="">
        <AccountRow name="1Password" hint={problem ?? onePasswordSummary(status)} tone={problem ? "danger" : undefined} busy={busy !== null}
          leaving={t("settings.logins.onePassword.disconnectBody")} disconnectLabel={t("tokenApps.disconnect", { name: "1Password" })} onDisconnect={disconnect}>
          <Button size="row" busy={busy === "refresh"} busyLabel={t("common.checking")} disabled={busy !== null} onClick={() => void run("refresh", refresh)}>{t("settings.logins.onePassword.refresh")}</Button>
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
        if (typed) void run("connect", () => connect(typed));
        else setError(t("connectApps.field.required", { field: t("settings.logins.onePassword.token") }));
      }}>
        <div className="ca-form">
          <FormField label={t("settings.logins.onePassword.token")} help={t("settings.logins.onePassword.guide")}>
            {(control) => <PasswordField {...control} name="onePasswordToken" autoComplete="off" showLabel={t("automations.address.revealSecret")} maxLength={8192} value={token} disabled={busy !== null} onValueChange={setToken} />}
          </FormField>
        </div>
        <SubmitRow problem={error} busy={busy !== null} busyHint={t("tokenApps.checking")} label={t("connectors.action.connect")} />
      </form>
    </Group>
  );
}
