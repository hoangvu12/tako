import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { reopenAppSignIn, sendAppSignInAddress, signInProblem, type AppSignInFlow, type AppSignInRequest } from "@/lib/app-sign-in";
import { useAppAccountSaves } from "@/state/server-data/connected-apps";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import type { AppListing, ConnectedAccount } from "../../../../../../packages/shared/connected-apps";
import { cn } from "@/lib/cn";
import { Button } from "@/components/atoms/Button";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { TextButton } from "@/components/atoms/TextButton";
import { TextField } from "@/components/atoms/TextField";
import { ColRow, ItemRow, NoteRow, rowCls, rowHintCls } from "@/components/molecules/Row";
import { AppFieldsForm, HelpText } from "./app-fields";
import { Fields, FormField, RowForm, SubmitRow } from "./form-parts";
import { connectsInOneClick, keyWay, refusalOf, signInWay, type AppConnections } from "./use-app-connections";

export interface ConnectTarget { label?: string; replaces?: Pick<ConnectedAccount, "id"> & Partial<Pick<ConnectedAccount, "way">> }
type SignInConnections = Pick<AppConnections, "state" | "flow" | "notAllowed" | "signIn" | "cancel">;

const requestOf = (listing: AppListing, target: ConnectTarget): AppSignInRequest =>
  ({ app: listing.id, ...(target.label ? { label: target.label } : {}), ...(target.replaces ? { replaces: target.replaces.id } : {}) });

function PasteAddress({ flow, name }: { flow: AppSignInFlow; name: string }) {
  const [address, setAddress] = useState("");
  const [empty, setEmpty] = useState(false);
  const busy = flow.step === "finishing";
  const submit = () => {
    if (busy) return;
    if (!address) { setEmpty(true); return; }
    sendAppSignInAddress(address);
  };
  return (
    <RowForm noValidate data-paste-address="" onSubmit={submit}>
      <Fields>
        <FormField label={t("connectApps.address.label")} help={t("connectApps.address.help", { name })}>
          {(control) => <TextField {...control} type="url" inputMode="url" dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} value={address} onValueChange={(typed) => { setAddress(typed); setEmpty(false); }} />}
        </FormField>
      </Fields>
      <SubmitRow problem={empty ? t("connectApps.address.required") : flow.problem} busy={busy} busyHint={t("connectApps.address.finishing")} label={t("connectApps.address.send")} />
    </RowForm>
  );
}

function SignInRow({ listing, target = {}, connections, mark, onStop }: {
  listing: AppListing;
  target?: ConnectTarget;
  connections: SignInConnections;
  mark?: ReactNode;
  onStop?: () => void;
}) {
  const name = listing.label;
  const [connect, openAgain, retry] = [t("connectors.action.connect"), t("connectors.card.openAgain"), t("connectApps.retry")];
  const oneWidth = (label: string) => <SteadyLabel words={[connect, openAgain, retry]}>{label}</SteadyLabel>;
  const flow = connections.flow?.request.app === listing.id && connections.flow.step !== "connected" ? connections.flow : null;
  const problem = flow?.step === "failed" ? flow.problem : refusalOf(listing, connections.notAllowed);
  if (flow && flow.step !== "failed") {
    const hint = <span role="status">{t(flow.step === "opening" ? "connectApps.signIn.opening" : flow.step === "finishing" ? "connectApps.address.finishing" : "connectApps.signIn.finishHere")}</span>;
    return (
      <div data-app-sign-in="waiting" className="contents">
        <ItemRow data-sign-in-row="" leading={mark} title={t("connectApps.signIn.waitingFor", { name })} hint={hint} error={flow.popupBlocked && t("connectApps.signIn.blocked")}>
          <Button look="quiet" size="row" onClick={connections.cancel}>{t("common.cancel")}</Button>
          <Button look={flow.popupBlocked ? "primary" : "secondary"} size="row" className="min-w-[124px]" disabled={flow.step === "opening"} onClick={reopenAppSignIn}>{oneWidth(openAgain)}</Button>
        </ItemRow>
        {flow.askAddress && <PasteAddress flow={flow} name={name} />}
      </div>
    );
  }
  return (
    <ItemRow leading={mark} title={t("connectors.card.signInTo", { label: name })} data-sign-in-row="" data-app-sign-in={problem ? "failed" : "ready"}
      hint={problem && !flow ? <span role="alert" className="text-warning">{problem}</span> : t("connectApps.signIn.about", { name })} error={flow && problem}>
      {flow && onStop && <Button look="quiet" size="row" onClick={onStop}>{t("common.cancel")}</Button>}
      <Button look="primary" size="row" className="min-w-[124px]" disabled={connections.state === "unread"}
        aria-label={problem ? undefined : t("connectApps.connectAria", { name })} onClick={() => connections.signIn(requestOf(listing, target))}>{oneWidth(problem ? retry : connect)}</Button>
    </ItemRow>
  );
}

function KeyHelp({ text }: { text: string }) {
  const id = useId();
  const note = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const shown = note.current;
    if (!shown || open) return;
    const watch = new ResizeObserver(() => setLong(shown.scrollHeight > shown.clientHeight + 1));
    watch.observe(shown);
    return () => watch.disconnect();
  }, [open]);
  return (
    <ColRow className="items-start gap-0.5">
      <p ref={note} id={id} className={cn(rowHintCls, "m-0 wrap-anywhere", open ? "whitespace-pre-line" : "line-clamp-2 overflow-clip")} onFocus={() => setOpen(true)}><HelpText text={text} /></p>
      {long && <TextButton aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="-ms-1.5">{t(open ? "chat.showLess" : "usage.page.more")}</TextButton>}
    </ColRow>
  );
}

export function OnComputer({ name, onCancel }: { name: string; onCancel?: () => void }) {
  return (
    <>
      <NoteRow>{t("connectApps.key.onComputer", { name })}</NoteRow>
      {onCancel && <div className={rowCls}><Button size="row" onClick={onCancel}>{t("common.cancel")}</Button></div>}
    </>
  );
}

function KeyForm({ listing, target, onDone }: { listing: AppListing; target: ConnectTarget; onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { connectWithKey } = useAppAccountSaves();
  const way = keyWay(listing);
  if (!way) return null;
  if (phoneApp()) return <OnComputer name={listing.label} onCancel={onDone} />;
  const submit = async (values: Record<string, unknown>) => {
    setBusy(true);
    setProblem(null);
    const { app: _app, ...request } = requestOf(listing, target);
    try {
      await connectWithKey(listing.id, { values, ...request });
      onDone?.();
    } catch (cause) {
      setProblem(signInProblem(cause));
    } finally {
      setBusy(false);
    }
  };
  return <AppFieldsForm fields={way.fields} top={way.help && <KeyHelp text={way.help} />} busyLabel={t("tokenApps.checking")} busy={busy} problem={problem} onSubmit={(values) => void submit(values)} onCancel={onDone} />;
}

export function ConnectWay({ listing, way, target = {}, connections, mark, onDone }: {
  listing: AppListing;
  way: "sign-in" | "key" | "none";
  target?: ConnectTarget;
  connections: SignInConnections;
  mark?: ReactNode;
  onDone?: () => void;
}) {
  const flow = connections.flow?.request.app === listing.id ? connections.flow : null;
  const refusal = refusalOf(listing, connections.notAllowed);
  const connected = way === "sign-in" && flow?.step === "connected" && !refusal;
  useEffect(() => { if (connected) onDone?.(); }, [connected]);
  if (way === "none") return <NoteRow>{t("connectApps.needsNothing", { name: listing.label })}</NoteRow>;
  if (way === "key") return <KeyForm listing={listing} target={target} onDone={onDone} />;
  if (connectsInOneClick(listing) || flow?.step === "waiting" || flow?.step === "finishing") return <SignInRow listing={listing} target={target} connections={connections} mark={mark} onStop={onDone && (() => { connections.cancel(); onDone(); })} />;
  const opening = flow?.step === "opening";
  return (
    <AppFieldsForm fields={signInWay(listing)?.fields ?? []} start={flow?.request.values} busyLabel={t("connectApps.signIn.opening")} busy={opening} problem={flow?.step === "failed" ? flow.problem : opening ? null : refusal}
      onSubmit={(values) => connections.signIn({ ...requestOf(listing, target), values })} onCancel={opening ? connections.cancel : onDone} />
  );
}
