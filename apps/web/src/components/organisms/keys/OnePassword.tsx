import { useState, type FormEvent } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { Spinner } from "@/components/atoms/Spinner";
import { PasswordField } from "@/components/atoms/PasswordField";
import { Button } from "@/components/atoms/Button";
import type { LoginBots, OnePasswordStatus, OnePasswordVault } from "../../../../../../packages/shared/logins";
import { t } from "@/lib/i18n";
import { onePasswordSummary } from "@/lib/one-password-summary";
import { useOnePasswordSaves } from "@/state/server-data/logins";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { LoginBotPicker } from "./LoginForm";
import { ItemRow, NavRow, NoteRow } from "@/components/molecules/Row";
import { Rows, RowSection } from "@/components/molecules/RowGroup";
import { Dialog } from "@/components/molecules/Dialog";
import { DRAWER_STUCK_ACTIONS } from "@/components/molecules/drawer-look";
import { cn } from "@/lib/cn";
import { friendlyError } from "@/lib/plain-error";
import { Problem } from "@/components/molecules/Problem";

function VaultAccess({ vault, bots, botNames, disabled }: {
  vault: OnePasswordVault;
  bots: ReadonlyArray<{ id: string; name: string }>;
  botNames: (value: LoginBots) => string;
  disabled: boolean;
}) {
  const { grant } = useOnePasswordSaves();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<LoginBots>(vault.bots);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try { await grant(vault.id, value); setEditing(false); }
    catch (cause) { setError(friendlyError(cause, t("settings.logins.onePassword.error"))); }
    setBusy(false);
  };
  return (
    <li className="flex flex-col" data-vault={vault.title}>
      <NavRow title={vault.title} hint={t(vault.items === 1 ? "settings.logins.onePassword.vaultUse.one" : "settings.logins.onePassword.vaultUse", { count: String(vault.items), who: botNames(vault.bots) })}
        disabled={disabled || busy} aria-expanded={editing} aria-label={t("settings.logins.onePassword.changeVault", { vault: vault.title })}
        onClick={() => { setValue(vault.bots); setEditing(!editing); }} />
      {editing && (
        <div className="flex flex-col gap-2 px-2 pb-2 pt-1">
          <LoginBotPicker value={value} onChange={setValue} bots={bots} disabled={busy} />
          <Problem at="inline">{error}</Problem>
          <div className="flex flex-wrap justify-end gap-2">
            <Button disabled={busy} onClick={() => setEditing(false)}>{t("logins.cancel")}</Button>
            <Button look="primary" busy={busy} onClick={() => void save()}>{t("settings.logins.saveChange")}</Button>
          </div>
        </div>
      )}
    </li>
  );
}

export function OnePasswordConnection({ status, disabled, bots, botNames, openNonce }: {
  openNonce: number;
  status: OnePasswordStatus;
  disabled: boolean;
  bots: ReadonlyArray<{ id: string; name: string }>;
  botNames: (value: LoginBots) => string;
}) {
  const { connect, refresh, disconnect } = useOnePasswordSaves();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"connect" | "refresh" | "disconnect" | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seenNonce, setSeenNonce] = useState(openNonce);
  if (openNonce !== seenNonce) { setSeenNonce(openNonce); setToken(""); setError(null); setConnecting(true); }
  if (status.connected && connecting) { setToken(""); setError(null); setConnecting(false); }
  const run = async (kind: NonNullable<typeof busy>, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try { await work(); if (kind === "connect") { setToken(""); setConnecting(false); } }
    catch (cause) { setError(friendlyError(cause, t("settings.logins.onePassword.error"))); }
    setBusy(null);
  };
  const askToDisconnect = async () => {
    const sure = await askConfirm({
      title: t("settings.logins.onePassword.disconnectTitle"),
      body: t("settings.logins.onePassword.disconnectBody"),
      confirmLabel: t("settings.logins.onePassword.disconnect"),
    });
    if (sure) await run("disconnect", disconnect);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (token.trim()) void run("connect", () => connect(token));
  };
  const tokenDialog = <WindowPresence>{connecting && (
    <Dialog data-panel-modal="onepassword" title={t("settings.logins.onePassword.title")} description={t("settings.w6c.logins.onePasswordGuide")} onClose={() => setConnecting(false)}>
      <form className="flex flex-col gap-3 drawer:gap-4" onSubmit={submit}>
          <PasswordField name="onePasswordToken" showLabel={t("automations.address.revealSecret")} autoComplete="off" spellCheck={false} maxLength={8192} value={token} data-autofocus
            onValueChange={setToken} disabled={disabled || busy !== null}
            aria-label={t("settings.logins.onePassword.token")} placeholder={t("settings.logins.onePassword.token")} />
        <Problem>{error}</Problem>
        <div className={cn("flex justify-end gap-2", DRAWER_STUCK_ACTIONS)}>
            <Button className="drawer:hidden" onClick={() => setConnecting(false)}>{t("common.cancel")}</Button>
            <Button look="primary" busy={busy === "connect"} type="submit" disabled={disabled || busy !== null || !token.trim()}>{t("settings.logins.onePassword.connect")}</Button>
        </div>
      </form>
    </Dialog>
  )}</WindowPresence>;
  if (!status.connected) return tokenDialog;
  return (
    <RowSection label={t("settings.logins.onePassword.title")} data-settings-block="onepassword">
      <section aria-label={t("settings.logins.onePassword.title")} data-onepassword>
        <Rows>
          <ItemRow title={t("settings.logins.onePassword.title")}
            hint={onePasswordSummary(status)} />
          {status.error && <NoteRow tone="danger">{status.error}</NoteRow>}
          {!!status.vaults?.length && (
            <ul className="flex flex-col" aria-label={t("settings.logins.onePassword.vaults")}>
              {status.vaults.map((vault) => <VaultAccess key={vault.id} vault={vault} bots={bots} botNames={botNames} disabled={disabled} />)}
            </ul>
          )}
          <NavRow drill={false} disabled={disabled || busy !== null} title={t("settings.logins.onePassword.refresh")}
            value={busy === "refresh" ? <Spinner /> : undefined} onClick={() => void run("refresh", refresh)} />
          <NavRow drill={false} disabled={disabled || busy !== null} title={t("settings.logins.onePassword.disconnect")} onClick={() => void askToDisconnect()} />
        </Rows>
        <Problem className="mt-2">{error}</Problem>
      </section>
    </RowSection>
  );
}
