import { useState } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useDeviceApi } from "@/lib/other-device";
import { EMAIL_ACCOUNTS_MAX, type EmailConnectAnswer, type EmailServerFields, type EmailStatus } from "../../../../packages/shared/email";
import { Pill } from "./connect-apps/AppRow";
import { AccountRow, AddRow, FormField, Note, SubmitRow } from "./connect-apps/detail-kit";
import { gmailBoxes, type Mailboxes } from "./connect-apps/use-mailboxes";
import { Group } from "./connect-apps/window-parts";

/** Where a mail server is, for when it can't be found from the address. */
export function EmailServerInputs({ value, onChange, className }: { value: EmailServerFields; onChange: (next: EmailServerFields) => void; className: string }) {
  const text = (name: "imapHost" | "smtpHost" | "username", label: string) => (
    <input type="text" autoComplete="off" spellCheck={false} dir="ltr" aria-label={label} placeholder={label} value={value[name] ?? ""} onChange={(event) => onChange({ ...value, [name]: event.target.value })} className={className} />
  );
  const port = (name: "imapPort" | "smtpPort", label: string) => (
    <input type="number" min={1} max={65535} autoComplete="off" dir="ltr" aria-label={label} placeholder={label} value={value[name] ?? ""} onChange={(event) => { const { [name]: _gone, ...rest } = value; onChange(event.target.value ? { ...rest, [name]: Number(event.target.value) } : rest); }} className={className} />
  );
  return (
    <div data-email-server-fields className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
      {text("imapHost", t("email.incomingServer"))}{port("imapPort", t("email.port"))}
      {text("smtpHost", t("email.outgoingServer"))}{port("smtpPort", t("email.port"))}
      <div className="col-span-2">{text("username", t("email.username"))}</div>
    </div>
  );
}

/** Tako's own mail: any mailbox on any mail host, connected with an address and a password. Guided, it is Gmail's app
 * password form and lists the Gmail addresses only. */
export function EmailCard({ mailboxes, guided = false }: { mailboxes: Mailboxes; guided?: boolean }) {
  const { status, failed, reload, show } = mailboxes;
  const request = useDeviceApi();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [server, setServer] = useState<EmailServerFields>({});
  const [needsServer, setNeedsServer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const answer = await request<EmailConnectAnswer>("/api/email/accounts", { method: "POST", body: JSON.stringify({ address: address.trim(), password, ...server }) });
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
      setDone(t(answer.sending.ok ? "email.connected" : "email.connectedNoSending", { count: answer.inbox.messages }));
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
  const accounts = guided ? gmailBoxes(status.accounts) : status.accounts;
  const formShown = adding || !accounts.length;
  const full = status.accounts.length >= EMAIL_ACCOUNTS_MAX;

  return (
    <div data-app-tile="email" data-email-state={status.state}>
      {accounts.length > 0 && (
        <Group title={t("connectApps.email.mailboxes")}>
          {accounts.map((account) => (
            <AccountRow key={account.address} name={account.address} hint={account.problem ?? t(account.smtpHost ? "connectApps.email.readsAndSends" : "connectApps.email.readsOnly")}
              tone={account.problem || !account.smtpHost ? "warn" : undefined} leaving={t("connectApps.email.leaving")} disconnectLabel={t("email.disconnect", { address: account.address })}
              onDisconnect={async () => { setDone(null); show(await request<EmailStatus>(`/api/email/accounts/${encodeURIComponent(account.address)}`, { method: "DELETE" })); }} />
          ))}
          {!adding && <AddRow name={t("email.addAnother")} hint={t("connectApps.email.count", { count: status.accounts.length, max: EMAIL_ACCOUNTS_MAX })} busy={full} onAdd={() => { setAdding(true); setError(null); setDone(null); }} />}
        </Group>
      )}
      {formShown && (
        <Group>
          <form data-email-form="" onSubmit={(event) => { event.preventDefault(); void connect(); }}>
            <div className="ca-form">
              <FormField label={t("email.address")} type="email" dir="ltr" value={address} onChange={(event) => setAddress(event.target.value)} />
              <FormField label={t(guided ? "connectApps.way.appPassword" : "email.password")} type="password" autoComplete="new-password" dir="ltr" value={password} onChange={(event) => setPassword(event.target.value)} />
              {needsServer && <div className="ca-form-field"><EmailServerInputs value={server} onChange={setServer} className="ca-input" /></div>}
              {!needsServer && !guided && <button type="button" className="ca-link" onClick={() => setNeedsServer(true)}>{t("email.typeServer")}</button>}
            </div>
            <SubmitRow hint={t("email.help")} problem={error} busy={busy} busyHint={t("email.checking")} label={t("connectors.action.connect")} onCancel={adding ? () => { setAdding(false); setError(null); } : undefined} />
          </form>
        </Group>
      )}
      {done && <p className="ca-foot" role="status">{done}</p>}
    </div>
  );
}
