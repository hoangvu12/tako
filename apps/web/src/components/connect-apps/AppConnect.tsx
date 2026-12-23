import { useId, useState, type FormEvent } from "react";

import { externalOpener } from "@/lib/app-links";
import { sendAppSignInAddress, reopenAppSignIn, signInProblem, type AppSignInFlow } from "@/lib/app-sign-in";
import { connectWithKey } from "@/lib/connected-apps";
import { t } from "@/lib/i18n";
import type { AppListing, AppWayIn, ConnectedAccount } from "../../../../../packages/shared/connected-apps";
import { ConnectBlock, type ConnectLine } from "./ConnectBlock";
import { AppFieldsForm } from "./app-fields";
import type { Primary } from "./PrimaryButton";
import { keyWay, signInWay, type AppConnections, type AppPhase } from "./use-app-connections";

/** What a connect is for: a first account, one more, or an account to sign in to again. */
export interface ConnectTarget { label?: string; replaces?: ConnectedAccount }

function HelpText({ text }: { text: string }) {
  const parts = text.replace(/\*\*|`/g, "").split(/(\[[^\]]+\]\(https:\/\/[^)\s]+\)|https:\/\/[^\s)]+[^\s).,])/g);
  return (
    <>
      {parts.map((part, index) => {
        const named = /^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/.exec(part);
        const url = named?.[2] ?? (part.startsWith("https://") ? part : null);
        return url ? <a key={index} className="ca-link" href={url} target="_blank" rel="noopener noreferrer">{named?.[1] ?? url}</a> : part;
      })}
    </>
  );
}

/** The way out when the app's page did not send the person back by itself. */
function PasteAddress({ flow, name }: { flow: AppSignInFlow; name: string }) {
  const id = useId();
  const [address, setAddress] = useState("");
  const [empty, setEmpty] = useState(false);
  const busy = flow.step === "finishing";
  const problem = empty ? t("connectApps.address.required") : flow.problem;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!address.trim()) { setEmpty(true); return; }
    sendAppSignInAddress(address);
  };
  return (
    <form className="ca-fields" noValidate data-paste-address="" onSubmit={submit}>
      <div className="ca-kit-field">
        <label htmlFor={id}>{t("connectApps.address.label")}</label>
        <input id={id} type="url" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} dir="ltr" value={address}
          aria-describedby={`${id}-help ${id}-problem`} aria-invalid={problem ? true : undefined}
          onChange={(event) => { setAddress(event.target.value); setEmpty(false); }} />
        <small id={`${id}-help`}>{t("connectApps.address.help", { name })}</small>
        <small id={`${id}-problem`} role="alert" data-tone="danger">{problem}</small>
      </div>
      <button type="submit" className="ca-pill" disabled={busy} aria-busy={busy || undefined}><span>{busy ? t("connectApps.address.finishing") : t("connectApps.address.send")}</span></button>
    </form>
  );
}

function statusLine(phase: AppPhase, name: string): ConnectLine | null {
  if (phase.kind === "failed") return { text: phase.problem, tone: "alert" };
  if (phase.kind !== "waiting") return null;
  if (phase.flow.blocked) return { text: t("connectApps.signIn.blocked"), tone: "alert" };
  if (phase.flow.step === "finishing") return { text: t("connectApps.address.finishing"), tone: "status" };
  return { text: t("connectApps.signIn.finish", { name }), tone: "status" };
}

/** One way in for an app in the list: its sign-in, its key, or a line that it needs neither. */
export function AppConnect({ listing, way: kind, phase, target = {}, connections, onDone }: {
  listing: AppListing;
  way: AppWayIn["kind"];
  phase: AppPhase;
  target?: ConnectTarget;
  connections: AppConnections;
  /** An account came in, or the person left the form. */
  onDone?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = listing.label;
  const request = { ...(target.label ? { label: target.label } : {}), ...(target.replaces ? { replaces: target.replaces.id } : {}) };
  const verb = target.replaces ? t("connectors.action.reconnect") : t("connectApps.connectApp", { name });

  if (kind === "none") return <ConnectBlock note={t("connectApps.needsNothing", { name })} primary={null} />;

  if (kind === "key") {
    const way = keyWay(listing);
    if (!way) return null;
    const submit = async (values: Record<string, unknown>) => {
      setBusy(true);
      setProblem(null);
      try {
        await connectWithKey(listing.id, { values, ...request });
        onDone?.();
      } catch (cause) {
        setProblem(signInProblem(cause));
      } finally {
        setBusy(false);
      }
    };
    return (
      <ConnectBlock data-app-key="" primary={null}>
        {way.help && <p className="ca-connect-note ca-connect-help"><HelpText text={way.help} /></p>}
        <AppFieldsForm fields={way.fields} submitLabel={verb} busyLabel={t("tokenApps.checking")} busy={busy} problem={problem} onSubmit={(values) => void submit(values)} onCancel={onDone} />
      </ConnectBlock>
    );
  }

  const way = signInWay(listing);
  if (!way) return null;
  const start = (values?: Record<string, unknown>) => connections.signIn({ app: listing.id, ...(values ? { values } : {}), ...request });
  if (phase.kind === "waiting") {
    const reopen: Primary = { label: t("connectApps.via.openAgain"), onClick: reopenAppSignIn, onCancel: connections.cancel, waiting: true, quiet: !phase.flow.blocked };
    return (
      <ConnectBlock data-app-sign-in="waiting" primary={reopen} line={statusLine(phase, name)}>
        {phase.flow.askAddress && <PasteAddress flow={phase.flow} name={name} />}
      </ConnectBlock>
    );
  }
  const opening = phase.kind === "opening";
  if (way.fields.length) {
    return (
      <ConnectBlock data-app-sign-in="fields" primary={null}>
        <AppFieldsForm fields={way.fields} submitLabel={verb} busyLabel={t("connectApps.signIn.opening")} busy={opening}
          problem={phase.kind === "failed" ? phase.problem : null} onSubmit={start} onCancel={opening ? connections.cancel : onDone} />
      </ConnectBlock>
    );
  }
  const primary: Primary = {
    label: phase.kind === "failed" ? t("connectors.action.retry") : verb,
    busy: opening, busyLabel: t("connectApps.signIn.opening"), disabled: phase.kind === "checking",
    onClick: () => start(), onCancel: connections.cancel,
  };
  const note = listing.id === "gmail" ? t("connectApps.gmail.what") : externalOpener() ? t("connectApps.signIn.inBrowser", { name }) : null;
  return <ConnectBlock data-app-sign-in="ready" note={note} primary={primary} line={statusLine(phase, name)} />;
}
