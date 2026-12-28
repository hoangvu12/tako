import { Fragment, useState } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { gmailBoxes, type Mailboxes } from "@/state/server-data/mailboxes";
import { EMAIL_ACCOUNTS_MAX, type EmailServerFields } from "../../../../../../packages/shared/email";
import { Button } from "@/components/atoms/Button";
import type { FieldSize } from "@/components/atoms/field-look";
import { PasswordField } from "@/components/atoms/PasswordField";
import { TextButton } from "@/components/atoms/TextButton";
import { TextField } from "@/components/atoms/TextField";
import { KeptVersions } from "@/components/organisms/settings/KeptRows";
import { AccountRow, AddRow, FormField, Note, SubmitRow } from "./detail-kit";
import { Group } from "./window-parts";

const LABELLED = "flex min-w-0 flex-col justify-end gap-1 text-small text-ink-secondary";

export function EmailServerInputs({ value, onChange, size }: { value: EmailServerFields; onChange: (next: EmailServerFields) => void; size?: FieldSize }) {
  const text = (name: "imapHost" | "smtpHost" | "username", label: string) => (
    <label className={LABELLED}>{label}<TextField size={size} autoComplete="off" autoCapitalize="none" spellCheck={false} dir="ltr" value={value[name] ?? ""} onValueChange={(next) => onChange({ ...value, [name]: next })} /></label>
  );
  const port = (name: "imapPort" | "smtpPort", label: string) => (
    <label className={LABELLED}>{label}<TextField size={size} type="number" min={1} max={65535} autoComplete="off" dir="ltr" value={String(value[name] ?? "")} onValueChange={(next) => { const { [name]: _gone, ...rest } = value; onChange(next ? { ...rest, [name]: Number(next) } : rest); }} /></label>
  );
  return (
    <div data-email-server-fields className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
      {text("imapHost", t("email.incomingServer"))}{port("imapPort", t("email.port"))}
      {text("smtpHost", t("email.outgoingServer"))}{port("smtpPort", t("email.port"))}
      <div className="col-span-2">{text("username", t("email.username"))}</div>
    </div>
  );
}

export function EmailCard({ mailboxes, say, gmailOnly = false }: { mailboxes: Mailboxes; say: (result: string | null) => void; gmailOnly?: boolean }) {
  const { status, failed } = mailboxes;
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [server, setServer] = useState<EmailServerFields>({});
  const [needsServer, setNeedsServer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordLabel = t(gmailOnly ? "connectApps.way.appPassword" : "email.password");

  const connect = async () => {
    if (busy) return;
    const missing = !address.trim() ? t("email.address") : !password ? passwordLabel : null;
    if (missing) { setError(t("connectApps.field.required", { field: missing })); return; }
    setBusy(true);
    setError(null);
    say(null);
    try {
      const answer = await mailboxes.connect({ address: address.trim(), ...server }, password);
      if (!answer.ok) {
        setError(answer.error);
        if (answer.needsServer) setNeedsServer(true);
        return;
      }
      setPassword("");
      setAdding(false);
      setNeedsServer(false);
      setServer({});
      setAddress("");
      say(t(answer.sending.ok ? "email.connected" : "email.connectedNoSending", { count: answer.inbox.messages }));
    } catch (cause) {
      setError(friendlyError(cause));
    } finally { setBusy(false); }
  };

  if (status?.state === "unavailable") return null;
  if (status === null) {
    return (
      <Group>
        {failed ? <div className="ca-row" data-one=""><Button size="row" onClick={() => void mailboxes.askAgain()}>{t("connectApps.retry")}</Button></div> : <Note>{t("common.checking")}</Note>}
      </Group>
    );
  }
  const accounts = gmailOnly ? gmailBoxes(status.accounts) : status.accounts;
  const formShown = adding || !accounts.length;
  const full = status.accounts.length >= EMAIL_ACCOUNTS_MAX;

  return (
    <div data-app-tile="email" data-email-state={status.state}>
      {accounts.length > 0 && (
        <Group title={t("connectApps.email.mailboxes")}>
          {accounts.map((account) => (
            <Fragment key={account.address}>
              <AccountRow name={account.address} hint={account.problem ?? t(account.smtpHost ? "connectApps.email.readsAndSends" : "connectApps.email.readsOnly")}
                tone={account.problem || !account.smtpHost ? "warn" : undefined} leaving={t("connectApps.email.leaving")} disconnectLabel={t("email.disconnect", { address: account.address })}
                onDisconnect={async () => { say(null); await mailboxes.disconnect(account.address); }} />
              <KeptVersions of="mailbox" entry={account.address} />
            </Fragment>
          ))}
          {!adding && <AddRow name={t("email.addAnother")} hint={t("connectApps.email.count", { count: status.accounts.length, max: EMAIL_ACCOUNTS_MAX })} busy={full} onAdd={() => { setAdding(true); setError(null); say(null); }} />}
        </Group>
      )}
      {formShown && (
        <Group>
          <form data-email-form="" onSubmit={(event) => { event.preventDefault(); void connect(); }}>
            <div className="ca-form">
              <FormField label={t("email.address")}>
                {(control) => <TextField {...control} type="email" autoComplete="off" autoCapitalize="none" spellCheck={false} dir="ltr" value={address} onValueChange={setAddress} />}
              </FormField>
              <FormField label={passwordLabel}>
                {(control) => <PasswordField {...control} autoComplete="new-password" showLabel={t("automations.address.revealSecret")} value={password} onValueChange={setPassword} />}
              </FormField>
              {needsServer && <div className="ca-form-field"><EmailServerInputs value={server} onChange={setServer} /></div>}
              {!needsServer && !gmailOnly && <div><TextButton look="accent" onClick={() => setNeedsServer(true)} className="-ms-1.5">{t("email.typeServer")}</TextButton></div>}
            </div>
            <SubmitRow hint={t("email.help")} problem={error} busy={busy} busyHint={t("email.checking")} label={t("connectors.action.connect")} onCancel={adding ? () => { setAdding(false); setError(null); } : undefined} />
          </form>
        </Group>
      )}
    </div>
  );
}
