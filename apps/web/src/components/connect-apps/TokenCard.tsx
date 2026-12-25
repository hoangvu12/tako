import { useEffect, useState, type FormEvent } from "react";

import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { openExternalLink } from "@/lib/app-links";
import { copyText } from "@/lib/copy-text";
import { phoneApp } from "@/lib/store-app";
import { tokenApp, type TokenAccountView, type TokenAppId, type TokenField } from "../../../../../packages/shared/app-tokens";
import { EmailCard } from "../EmailCard";
import { Pill } from "./AppRow";
import { OnComputer } from "./AppConnect";
import { AccountRow, AddRow, Note } from "./detail-kit";
import { StepGuide, type GuideStep } from "./StepGuide";
import { gmailBoxes, type Mailboxes } from "./use-mailboxes";
import type { TokenApps } from "./use-token-apps";
import { Group } from "./window-parts";

const FIELD_LABEL: Record<TokenField["key"], LocaleKey> = {
  token: "tokenApps.field.token", key: "tokenApps.field.key", email: "tokenApps.field.email", site: "tokenApps.field.site", shop: "tokenApps.field.shop",
};

/** One app connected with the person's own token or a sign-in to Tako's own app: its accounts, then a guide.
 * `preferToken` picks the token steps over a ready sign-in; the page's other ways switch it. */
export function TokenCard({ app, tokens, replacing: startReplacing, preferToken = false, say }: { app: TokenAppId; tokens: TokenApps; replacing?: string; preferToken?: boolean; say: (result: string | null) => void }) {
  const spec = tokenApp(app)!;
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState(false);
  const [justConnected, setJustConnected] = useState(false);
  // the refused account a new token takes over, so bots keep their access to it
  const [replacing, setReplacing] = useState<string | undefined>(startReplacing);
  const accounts = tokens.accounts(app);
  const nativeReady = spec.native === true && tokens.status?.native[app] === true;
  const flow = tokens.device?.app === app ? tokens.device : null;
  const replaced = replacing !== undefined && tokens.status !== null && !accounts.some((account) => account.id === replacing);
  useEffect(() => {
    if (!replaced) return;
    setReplacing(undefined);
    setJustConnected(true);
  }, [replaced]);
  // switching ways means connecting that way now: its steps show, even beside accounts already there
  const [shownWay, setShownWay] = useState(preferToken);
  if (shownWay !== preferToken) {
    setShownWay(preferToken);
    setError(null);
    if (accounts.length > 0) setAdding(true);
  }
  const guiding = accounts.length === 0 || adding || flow !== null || replacing !== undefined;
  const byToken = spec.fields.length > 0 && (!nativeReady || preferToken);
  const onComputer = byToken && phoneApp();

  const submit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const problem = await tokens.connect(app, values, replacing);
    setBusy(false);
    if (problem) { setError(problem); return; }
    setValues({});
    setAdding(false);
    setReplacing(undefined);
    setOpened(false);
    setJustConnected(true);
  };
  const signIn = async (replaces = replacing) => {
    setError(null);
    setJustConnected(false);
    const problem = await tokens.startDevice(app, replaces);
    if (problem) setError(problem);
  };
  const reconnect = (id: string) => {
    setReplacing(id);
    setAdding(false);
    if (nativeReady && !preferToken) void signIn(id);
  };
  const filled = spec.fields.every((field) => values[field.key]?.trim());

  const tokenSteps: GuideStep[] = !spec.fields.length ? [] : [
    { key: "open", text: t("tokenApps.line.open", { name: spec.label }), done: opened || filled,
      action: <Pill label={t("tokenApps.openApp", { name: spec.label })} onClick={() => { setOpened(true); void openExternalLink(spec.settingsUrl); }} /> },
    { key: "make", text: t(`tokenApps.how.${app}` as LocaleKey), done: filled },
    { key: "paste", text: t("tokenApps.line.paste"), done: false,
      action: (
        <form data-token-form="" className="ca-guide-action" onSubmit={(event) => void submit(event)}>
          {spec.fields.map((field) => (
            <input key={field.key} className="ca-input" aria-label={t(FIELD_LABEL[field.key])} type={field.secret ? "password" : "text"} autoComplete="off" spellCheck={false} dir="ltr"
              placeholder={t(FIELD_LABEL[field.key])} value={values[field.key] ?? ""} aria-invalid={error ? true : undefined}
              onChange={(event) => { setValues((now) => ({ ...now, [field.key]: event.target.value })); setError(null); setOpened(true); }} />
          ))}
          <Pill type="submit" tone="primary" label={busy ? t("tokenApps.checking") : t("connectors.action.connect")} widthReservedFor={[t("tokenApps.checking"), t("connectors.action.connect")]} disabled={busy || !filled} aria-busy={busy || undefined} />
        </form>
      ) },
  ];
  const nativeSteps: GuideStep[] = [
    { key: "sign-in", text: t("tokenApps.line.signIn", { name: spec.label }), done: flow !== null,
      action: <Pill tone="primary" label={t("tokenApps.signIn", { name: spec.label })} disabled={!nativeReady} onClick={() => void signIn()} /> },
    flow?.start.userCode
      ? { key: "code", text: t("tokenApps.line.code", { name: spec.label }), done: false,
        action: (
          <>
            <span className="ca-token-code" data-device-code="">{flow.start.userCode}</span>
            <Pill tone="primary" label={t("tokenApps.device.open", { name: spec.label })} onClick={() => void openExternalLink(flow.start.verificationUrl)} />
            <Pill label={t("tokenApps.device.copy")} onClick={() => void copyText(flow.start.userCode!)} />
          </>
        ) }
      : { key: "finish", text: t("tokenApps.line.finish", { name: spec.label }), done: false,
        action: flow ? <Pill label={t("tokenApps.device.openAgain")} onClick={() => void openExternalLink(flow.start.verificationUrl)} /> : undefined },
  ];

  const stop = () => { tokens.stopDevice(); setReplacing(undefined); setAdding(false); setError(null); };
  const cancel = flow || replacing || adding ? stop : undefined;
  const leaving = (going: TokenAccountView) => {
    if (going.needsReconnect) return "";
    const next = accounts.find((account) => account.id !== going.id && !account.needsReconnect);
    return next ? t("connectApps.account.leaving.usual", { account: next.label }) : t("connectApps.account.leaving.last");
  };
  const tip = t("connectApps.account.leaving.key", { name: spec.label });
  return (
    <div data-token-app={app}>
      {accounts.length > 0 && (
        <Group title={t("connectApps.accounts")}>
          {accounts.map((account) => (
            <AccountRow key={account.id} name={account.label} data-needs-sign-in={account.needsReconnect ? "" : undefined}
              hint={account.needsReconnect ? t("connectApps.account.ranOut") : t(account.via === "device" ? "tokenApps.viaDevice" : "tokenApps.viaToken")} tone={account.needsReconnect ? "warn" : undefined}
              leaving={leaving(account)} tip={tip} disconnectLabel={t("tokenApps.disconnect", { name: account.label })} onDisconnect={() => { if (replacing === account.id) stop(); return tokens.remove(account.id).then(() => say(tip)); }}>
              {account.needsReconnect && replacing !== account.id && (
                <Pill label={t("connectApps.signInAgain")} data-again="" aria-label={t("connectApps.signInAgain.account", { service: spec.label, account: account.label })} onClick={() => reconnect(account.id)} />
              )}
            </AccountRow>
          ))}
          {!guiding && !onComputer && <AddRow name={t("tokenApps.addAnother")} hint={t("connectApps.addAccount.hint")} onAdd={() => { setAdding(true); setError(null); setJustConnected(false); }} />}
        </Group>
      )}
      {guiding && (
        <Group>
          {onComputer ? <OnComputer name={spec.label} onCancel={cancel} /> : <StepGuide label={t("tokenApps.guide", { name: spec.label })} steps={byToken ? tokenSteps : nativeSteps} />}
          {error && <Note tone="danger">{error}</Note>}
          {flow?.state === "waiting" && <Note>{t("tokenApps.device.waiting")}</Note>}
          {flow?.state === "failed" && <Note tone="danger">{flow.message ?? t("tokenApps.device.expired")}</Note>}
          {spec.native && !nativeReady && !byToken && <Note>{t("tokenApps.device.notReady")}</Note>}
          {cancel && !onComputer && <div className="ca-row" data-one=""><Pill label={t("common.cancel")} onClick={cancel} /></div>}
        </Group>
      )}
      {justConnected && accounts.length > 0 && !guiding && <p className="ca-foot" role="status" data-guide-finished="">{t("tokenApps.done", { name: spec.label })}</p>}
      <p className="ca-foot">{t("tokenApps.free")}</p>
    </div>
  );
}

export function GmailPassword({ mailboxes, say }: { mailboxes: Mailboxes; say: (result: string | null) => void }) {
  const [opened, setOpened] = useState(false);
  const connected = gmailBoxes(mailboxes.status?.accounts ?? []).length > 0;
  return (
    <>
      {!connected && (
        <Group data-gmail-password="">
          <StepGuide label={t("tokenApps.guide", { name: "Gmail" })} steps={[
            { key: "open", text: t("tokenApps.gmail.step1"), done: opened,
              action: <Pill label={t("tokenApps.gmail.make")} onClick={() => { setOpened(true); void openExternalLink("https://myaccount.google.com/apppasswords"); }} /> },
            { key: "copy", text: t("tokenApps.gmail.step2") },
            { key: "paste", text: t("tokenApps.gmail.step3") },
          ]} />
        </Group>
      )}
      <EmailCard mailboxes={mailboxes} say={say} gmailOnly />
      {!connected && <p className="ca-foot">{t("tokenApps.gmail.work")}</p>}
    </>
  );
}
