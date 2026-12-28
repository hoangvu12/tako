import { useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { gmailBoxes, type Mailboxes } from "@/state/server-data/mailboxes";
import type { LocaleKey } from "@/locales";
import { openExternalLink } from "@/lib/app-links";
import { phoneApp } from "@/lib/store-app";
import { tokenApp, type TokenAccountView, type TokenAppId, type TokenField } from "../../../../../../packages/shared/app-tokens";
import { EmailCard } from "./EmailCard";
import { OnComputer } from "./AppConnect";
import { AccountRow, AddRow } from "./AccountRow";
import { Button } from "@/components/atoms/Button";
import { PasswordField } from "@/components/atoms/PasswordField";
import { TextField } from "@/components/atoms/TextField";
import { CopyButton } from "@/components/molecules/CopyButton";
import { NoteRow, rowCls } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { StepGuide, type GuideStep } from "./StepGuide";
import type { TokenApps } from "./use-token-apps";
import { UnderTheCard } from "./window-parts";

const FIELD_LABEL: Record<TokenField["key"], LocaleKey> = {
  token: "tokenApps.field.token", key: "tokenApps.field.key", email: "tokenApps.field.email", site: "tokenApps.field.site", shop: "tokenApps.field.shop",
};

export function TokenCard({ app, tokens, replacing: startReplacing, preferToken = false, say }: { app: TokenAppId; tokens: TokenApps; replacing?: string; preferToken?: boolean; say: (result: string | null) => void }) {
  const spec = tokenApp(app)!;
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState(false);
  const [justConnected, setJustConnected] = useState(false);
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
  const [shownWay, setShownWay] = useState(preferToken);
  if (shownWay !== preferToken) {
    setShownWay(preferToken);
    setError(null);
    if (accounts.length > 0) setAdding(true);
  }
  const guiding = accounts.length === 0 || adding || flow !== null || replacing !== undefined;
  const byToken = spec.fields.length > 0 && (!nativeReady || preferToken);
  const onComputer = byToken && phoneApp();

  const submit = async () => {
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
      action: <Button size="row" onClick={() => { setOpened(true); void openExternalLink(spec.settingsUrl); }}>{t("tokenApps.openApp", { name: spec.label })}</Button> },
    { key: "make", text: t(`tokenApps.how.${app}` as LocaleKey), done: filled },
    { key: "paste", text: t("tokenApps.line.paste"), done: false,
      action: (
        <form data-token-form="" className="inline-flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          {spec.fields.map((field) => {
            const label = t(FIELD_LABEL[field.key]);
            const common = {
              "aria-label": label, placeholder: label, wrong: error !== null, className: "w-[220px]", value: values[field.key] ?? "",
              onValueChange: (next: string) => { setValues((now) => ({ ...now, [field.key]: next })); setError(null); setOpened(true); },
            };
            return field.secret ? <PasswordField key={field.key} {...common} autoComplete="off" showLabel={t("automations.address.revealSecret")} />
              : <TextField key={field.key} {...common} autoComplete="off" spellCheck={false} dir="ltr" />;
          })}
          <Button type="submit" look="primary" busy={busy} busyLabel={t("tokenApps.checking")} disabled={!filled}>{t("connectors.action.connect")}</Button>
        </form>
      ) },
  ];
  const nativeSteps: GuideStep[] = [
    { key: "sign-in", text: t("tokenApps.line.signIn", { name: spec.label }), done: flow !== null,
      action: <Button look="primary" size="row" disabled={!nativeReady} onClick={() => void signIn()}>{t("tokenApps.signIn", { name: spec.label })}</Button> },
    flow?.start.userCode
      ? { key: "code", text: t("tokenApps.line.code", { name: spec.label }), done: false,
        action: (
          <>
            <span className="rounded-field bg-fill px-3 py-1.5 font-mono text-title tracking-[0.08em] select-all" data-device-code="">{flow.start.userCode}</span>
            <Button look="primary" size="row" onClick={() => void openExternalLink(flow.start.verificationUrl)}>{t("tokenApps.device.open", { name: spec.label })}</Button>
            <CopyButton size="row" text={flow.start.userCode}>{t("tokenApps.device.copy")}</CopyButton>
          </>
        ) }
      : { key: "finish", text: t("tokenApps.line.finish", { name: spec.label }), done: false,
        action: flow ? <Button size="row" onClick={() => void openExternalLink(flow.start.verificationUrl)}>{t("tokenApps.device.openAgain")}</Button> : undefined },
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
    <div data-token-app={app} className="contents">
      {accounts.length > 0 && (
        <Card label={t("connectApps.accounts")}>
          {accounts.map((account) => (
            <AccountRow key={account.id} name={account.label} data-needs-sign-in={account.needsReconnect ? "" : undefined}
              hint={account.needsReconnect ? t("connectApps.account.ranOut") : t(account.via === "device" ? "tokenApps.viaDevice" : "tokenApps.viaToken")} warns={account.needsReconnect}
              leaving={leaving(account)} tip={tip} disconnectLabel={t("tokenApps.disconnect", { name: account.label })} onDisconnect={() => { if (replacing === account.id) stop(); return tokens.remove(account.id).then(() => say(tip)); }}>
              {account.needsReconnect && replacing !== account.id && (
                <Button size="row" data-again="" aria-label={t("connectApps.signInAgain.account", { service: spec.label, account: account.label })} onClick={() => reconnect(account.id)}>{t("connectApps.signInAgain")}</Button>
              )}
            </AccountRow>
          ))}
          {!guiding && !onComputer && <AddRow name={t("tokenApps.addAnother")} hint={t("connectApps.addAccount.hint")} onAdd={() => { setAdding(true); setError(null); setJustConnected(false); }} />}
        </Card>
      )}
      {guiding && (
        <Card>
          {onComputer ? <OnComputer name={spec.label} onCancel={cancel} /> : <StepGuide label={t("tokenApps.guide", { name: spec.label })} steps={byToken ? tokenSteps : nativeSteps} />}
          {error && <NoteRow tone="danger">{error}</NoteRow>}
          {flow?.state === "waiting" && <NoteRow>{t("tokenApps.device.waiting")}</NoteRow>}
          {flow?.state === "failed" && <NoteRow tone="danger">{flow.message ?? t("tokenApps.device.expired")}</NoteRow>}
          {spec.native && !nativeReady && !byToken && <NoteRow>{t("tokenApps.device.notReady")}</NoteRow>}
          {cancel && !onComputer && <div className={rowCls}><Button size="row" onClick={cancel}>{t("common.cancel")}</Button></div>}
        </Card>
      )}
      {justConnected && accounts.length > 0 && !guiding && <UnderTheCard role="status" data-guide-finished="">{t("tokenApps.done", { name: spec.label })}</UnderTheCard>}
      <UnderTheCard>{t("tokenApps.free")}</UnderTheCard>
    </div>
  );
}

export function GmailPassword({ mailboxes, say }: { mailboxes: Mailboxes; say: (result: string | null) => void }) {
  const [opened, setOpened] = useState(false);
  const connected = gmailBoxes(mailboxes.status?.accounts ?? []).length > 0;
  return (
    <>
      {!connected && (
        <Card data-gmail-password="">
          <StepGuide label={t("tokenApps.guide", { name: "Gmail" })} steps={[
            { key: "open", text: t("tokenApps.gmail.step1"), done: opened,
              action: <Button size="row" onClick={() => { setOpened(true); void openExternalLink("https://myaccount.google.com/apppasswords"); }}>{t("tokenApps.gmail.make")}</Button> },
            { key: "copy", text: t("tokenApps.gmail.step2") },
            { key: "paste", text: t("tokenApps.gmail.step3") },
          ]} />
        </Card>
      )}
      <EmailCard mailboxes={mailboxes} say={say} gmailOnly />
      {!connected && <UnderTheCard>{t("tokenApps.gmail.work")}</UnderTheCard>}
    </>
  );
}
