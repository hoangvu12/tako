import { Fragment, useState } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { gmailBoxes, type Mailboxes } from "@/state/server-data/mailboxes";
import { EMAIL_ACCOUNTS_MAX, type EmailServerFields } from "../../../../../../packages/shared/email";
import type { FieldSize } from "@/components/atoms/field-look";
import { PasswordField } from "@/components/atoms/PasswordField";
import { TextButton } from "@/components/atoms/TextButton";
import { TextField } from "@/components/atoms/TextField";
import { KeptVersions } from "@/components/organisms/settings/KeptRows";
import { LoadFailed } from "@/components/molecules/LoadFailed";
import { NoteRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { AccountRow, AddRow } from "./AccountRow";
import { Fields, FormField, RowForm, SubmitRow } from "./form-parts";

export function EmailServerInputs({ value, onChange, size }: { value: EmailServerFields; onChange: (next: EmailServerFields) => void; size?: FieldSize }) {
  const text = (name: "imapHost" | "smtpHost" | "username", label: string) => (
    <FormField label={label}>
      {(control) => <TextField {...control} size={size} autoComplete="off" autoCapitalize="none" spellCheck={false} dir="ltr" value={value[name] ?? ""} onValueChange={(next) => onChange({ ...value, [name]: next })} />}
    </FormField>
  );
  const port = (name: "imapPort" | "smtpPort") => (
    <FormField label={t("email.port")}>
      {(control) => <TextField {...control} size={size} type="number" min={1} max={65535} autoComplete="off" dir="ltr" value={String(value[name] ?? "")} onValueChange={(next) => { const { [name]: _gone, ...rest } = value; onChange(next ? { ...rest, [name]: Number(next) } : rest); }} />}
    </FormField>
  );
  return (
    <div data-email-server-fields className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-x-2.5 gap-y-3">
      {text("imapHost", t("email.incomingServer"))}{port("imapPort")}
      {text("smtpHost", t("email.outgoingServer"))}{port("smtpPort")}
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
  const [missing, setMissing] = useState<"address" | "password" | null>(null);
  const passwordLabel = t(gmailOnly ? "connectApps.way.appPassword" : "email.password");

  const connect = async () => {
    if (busy) return;
    const empty = !address.trim() ? "address" : !password ? "password" : null;
    setMissing(empty);
    if (empty) { setError(t("connectApps.field.required", { field: empty === "address" ? t("email.address") : passwordLabel })); return; }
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
  if (status === null) return <Card>{failed ? <LoadFailed askAgain={mailboxes.askAgain} /> : <NoteRow aria-busy="true">{t("common.checking")}</NoteRow>}</Card>;
  const accounts = gmailOnly ? gmailBoxes(status.accounts) : status.accounts;
  const formShown = adding || !accounts.length;
  const full = status.accounts.length >= EMAIL_ACCOUNTS_MAX;

  return (
    <div data-app-tile="email" data-email-state={status.state} className="contents">
      {accounts.length > 0 && (
        <Card label={t("connectApps.email.mailboxes")}>
          {accounts.map((account) => (
            <Fragment key={account.address}>
              <AccountRow name={account.address} hint={account.problem ?? t(account.smtpHost ? "connectApps.email.readsAndSends" : "connectApps.email.readsOnly")}
                warns={Boolean(account.problem) || !account.smtpHost} leaving={t("connectApps.email.leaving")} disconnectLabel={t("email.disconnect", { address: account.address })}
                onDisconnect={async () => { say(null); await mailboxes.disconnect(account.address); }} />
              <KeptVersions of="mailbox" entry={account.address} />
            </Fragment>
          ))}
          {!adding && <AddRow name={t("email.addAnother")} hint={t("connectApps.email.count", { count: status.accounts.length, max: EMAIL_ACCOUNTS_MAX })} busy={full} onAdd={() => { setAdding(true); setError(null); say(null); }} />}
        </Card>
      )}
      {formShown && (
        <Card>
          <RowForm data-email-form="" onSubmit={() => void connect()}>
            <Fields>
              <FormField label={t("email.address")}>
                {(control) => <TextField {...control} wrong={missing === "address"} type="email" autoComplete="off" autoCapitalize="none" spellCheck={false} dir="ltr" value={address} onValueChange={setAddress} />}
              </FormField>
              <FormField label={passwordLabel}>
                {(control) => <PasswordField {...control} wrong={missing === "password"} autoComplete="new-password" showLabel={t("automations.address.revealSecret")} value={password} onValueChange={setPassword} />}
              </FormField>
              {needsServer && <EmailServerInputs value={server} onChange={setServer} />}
              {!needsServer && !gmailOnly && <div className="px-1"><TextButton look="accent" onClick={() => setNeedsServer(true)}>{t("email.typeServer")}</TextButton></div>}
            </Fields>
            <SubmitRow hint={t("email.help")} problem={error} busy={busy} busyHint={t("email.checking")} label={t("connectors.action.connect")} onCancel={adding ? () => { setAdding(false); setError(null); setMissing(null); } : undefined} />
          </RowForm>
        </Card>
      )}
    </div>
  );
}
