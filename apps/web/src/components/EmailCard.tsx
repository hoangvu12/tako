import { Fragment, useState } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { sendSealed } from "@/lib/sealed-send";
import { EMAIL_ACCOUNTS_MAX, emailSealTarget, type EmailConnectAnswer, type EmailServerFields, type EmailStatus } from "../../../../packages/shared/email";
import { KeptVersions } from "./KeptRows";
import { Pill } from "./connect-apps/AppRow";
import { AccountRow, AddRow, FormField, Note, SubmitRow } from "./connect-apps/detail-kit";
import { gmailBoxes, type Mailboxes } from "./connect-apps/use-mailboxes";
import { Group } from "./connect-apps/window-parts";

const LABELLED = "flex min-w-0 flex-col justify-end gap-1 text-[12px] leading-4 text-ink-secondary";

/** Where a mail server is, for when it can't be found from the address. */
export function EmailServerInputs({ value, onChange, className }: { value: EmailServerFields; onChange: (next: EmailServerFields) => void; className: string }) {
  const text = (name: "imapHost" | "smtpHost" | "username", label: string) => (
    <label className={LABELLED}>{label}<input type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} dir="ltr" value={value[name] ?? ""} onChange={(event) => onChange({ ...value, [name]: event.target.value })} className={className} /></label>
  );
  const port = (name: "imapPort" | "smtpPort", label: string) => (
    <label className={LABELLED}>{label}<input type="number" min={1} max={65535} autoComplete="off" dir="ltr" value={value[name] ?? ""} onChange={(event) => { const { [name]: _gone, ...rest } = value; onChange(event.target.value ? { ...rest, [name]: Number(event.target.value) } : rest); }} className={className} /></label>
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
  const { status, failed, request, reload, show } = mailboxes;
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
      const mailbox = { address: address.trim(), ...server };
      const answer = await sendSealed("email.connect", emailSealTarget(mailbox), { password }, (sealed) =>
        request<EmailConnectAnswer>("/api/email/accounts", { method: "POST", body: JSON.stringify({ ...mailbox, sealed }) }), request);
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
      await reload();
    } catch (cause) {
      setError(friendlyError(cause));
    } finally { setBusy(false); }
  };

  if (status?.state === "unavailable") return null;
  if (status === null) {
    return (
      <Group>
        {failed ? <div className="ca-row" data-one=""><Pill label={t("connectApps.retry")} onClick={() => void reload()} /></div> : <Note>{t("common.checking")}</Note>}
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
                onDisconnect={async () => { say(null); show(await request<EmailStatus>(`/api/email/accounts/${encodeURIComponent(account.address)}`, { method: "DELETE" })); }} />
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
              <FormField label={t("email.address")} type="email" dir="ltr" value={address} onChange={(event) => setAddress(event.target.value)} />
              <FormField label={passwordLabel} type="password" autoComplete="new-password" dir="ltr" value={password} onChange={(event) => setPassword(event.target.value)} />
              {needsServer && <div className="ca-form-field"><EmailServerInputs value={server} onChange={setServer} className="ca-input" /></div>}
              {!needsServer && !gmailOnly && <button type="button" className="ca-link" onClick={() => setNeedsServer(true)}>{t("email.typeServer")}</button>}
            </div>
            <SubmitRow hint={t("email.help")} problem={error} busy={busy} busyHint={t("email.checking")} label={t("connectors.action.connect")} onCancel={adding ? () => { setAdding(false); setError(null); } : undefined} />
          </form>
        </Group>
      )}
    </div>
  );
}
