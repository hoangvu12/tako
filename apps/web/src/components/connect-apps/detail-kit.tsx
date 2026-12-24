import { useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { systemDialogs } from "@/lib/system-dialog";
import { ConfirmPage } from "@/mobile/sheets/ConfirmPage";
import { NamePage } from "@/mobile/sheets/NamePage";
import { askConfirm } from "../ConfirmDialog";
import { Icon } from "../Icon";
import { Pill, RowWords, type HintTone } from "./AppRow";
import "./connect-apps.css";

type Marks = Record<`data-${string}`, string | undefined>;

export function ActionRow({ mark, name, hint, tone, children, ...rest }: { mark?: ReactNode; name: ReactNode; hint?: ReactNode; tone?: HintTone; children?: ReactNode } & Marks) {
  return (
    <div className="ca-row" data-one={hint ? undefined : ""} {...rest}>
      {mark}
      <RowWords name={name} hint={hint} tone={tone} />
      {children}
    </div>
  );
}

export function AccountMark({ add = false }: { add?: boolean }) {
  return <span className="ca-who" data-add={add ? "" : undefined} aria-hidden="true"><Icon name={add ? "plus" : "person"} size={16} /></span>;
}

export function AccountRow({ name, hint, tone, leaving, tip = "", disconnectLabel, busy = false, onDisconnect, children, ...rest }: {
  name: string;
  hint?: string;
  tone?: HintTone;
  leaving: string;
  tip?: string;
  disconnectLabel: string;
  busy?: boolean;
  onDisconnect: () => Promise<unknown>;
  children?: ReactNode;
} & Marks) {
  const [step, setStep] = useState<"rest" | "asking" | "leaving">("rest");
  const [problem, setProblem] = useState<string | null>(null);
  const out = useRef<HTMLButtonElement>(null);
  const phone = phoneApp();
  const inSheet = phone && !systemDialogs();
  const asking = !phone && step !== "rest";
  const said = asking && leaving;
  const wholeQuestion = [leaving, tip].filter(Boolean).join(" ");
  const disconnect = () => {
    setStep("leaving");
    return onDisconnect().then(() => true, (cause: unknown) => {
      setStep(inSheet ? "asking" : "rest");
      setProblem(friendlyError(cause));
      return false;
    });
  };
  const ask = () => {
    if (!phone || inSheet) { setStep("asking"); return; }
    void askConfirm({ title: disconnectLabel, body: wholeQuestion, confirmLabel: t("connectors.disconnect") }).then((sure) => { if (sure) void disconnect(); });
  };
  const stay = () => { setStep("rest"); setProblem(null); };
  const row = (
    <ActionRow mark={<AccountMark />} name={name} hint={problem && step === "rest" ? <span role="alert">{problem}</span> : said ? <span role="status">{said}</span> : hint}
      tone={problem && step === "rest" ? "danger" : said ? undefined : tone} data-one={undefined} data-account-row="" {...rest}>
      {asking ? <Pill label={t("common.cancel")} tone="quiet" disabled={step === "leaving"} onClick={() => { stay(); out.current?.focus(); }} /> : children}
      <button ref={out} type="button" className="ca-pill" data-tone={asking ? "danger" : "quiet"} disabled={busy || step === "leaving"} aria-busy={step === "leaving" || undefined} aria-label={disconnectLabel}
        onClick={(event) => {
          setProblem(null);
          if (!asking) ask();
          else if (event.detail < 2) void disconnect();
        }}>
        <span>{t("connectors.disconnect")}</span>
      </button>
    </ActionRow>
  );
  if (!inSheet) return row;
  return (
    <>
      {row}
      <ConfirmPage open={step !== "rest"} title={t("connectors.disconnect")} heading={disconnectLabel} body={wholeQuestion} action={t("connectors.disconnect")} errorMessage={problem ?? undefined}
        onConfirm={disconnect} onCancel={stay} />
    </>
  );
}

export function AddRow({ name, hint, value, inputLabel, maxLength = 60, busy = false, onAdd }: { name: string; hint?: string; value?: string; inputLabel?: string; maxLength?: number; busy?: boolean; onAdd: (label: string) => void }) {
  const [naming, setNaming] = useState(false);
  const [label, setLabel] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const phone = phoneApp();
  const placeholder = t("connectApps.addAccount.name");
  const start = () => {
    const dialogs = phone && systemDialogs();
    if (!inputLabel) onAdd("");
    else if (!dialogs) setNaming(true);
    else {
      void dialogs.form({ title: name, saveLabel: t("connectors.action.continue"), cancelLabel: t("common.cancel"), fields: [{ id: "name", label: inputLabel, value: "", placeholder, required: true, maxLength, autoFocus: true }] })
        .then((answer) => { if (answer.saved && answer.values.name?.trim()) onAdd(answer.values.name.trim()); });
    }
  };
  if (!naming || phone) {
    return (
      <>
        <button type="button" className="ca-row ca-row-link" disabled={busy} data-add-account="" data-one={hint ? undefined : ""} onClick={start}>
          <AccountMark add />
          <RowWords name={name} hint={hint} />
          {value && <span className="ca-row-value">{value}</span>}
        </button>
        {phone && inputLabel && <NamePage open={naming} title={name} label={inputLabel} placeholder={placeholder} maxLength={maxLength} action={t("connectors.action.continue")} onSave={async (given) => { setNaming(false); onAdd(given); return "saved"; }} onCancel={() => setNaming(false)} />}
      </>
    );
  }
  const stop = () => { setNaming(false); setLabel(""); };
  return (
    <form className="ca-row" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); stop(); } }} onSubmit={(event) => {
      event.preventDefault();
      const given = label.trim();
      if (!given) { input.current?.focus(); return; }
      onAdd(given);
      stop();
    }}>
      <AccountMark add />
      <input ref={input} autoFocus className="ca-input" value={label} maxLength={maxLength} autoComplete="off" spellCheck={false} placeholder={placeholder} aria-label={inputLabel} onChange={(event) => setLabel(event.target.value)} />
      <Pill label={t("common.cancel")} tone="quiet" onClick={stop} />
      <Pill type="submit" label={t("connectors.action.continue")} tone="primary" />
    </form>
  );
}

export function FormField({ label, help, problem, narrow = false, id: given, children, ...input }: {
  label: string;
  help?: ReactNode;
  problem?: string;
  narrow?: boolean;
  children?: (field: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "children">) {
  const own = useId();
  const id = given ?? own;
  const field = { id, "aria-describedby": [help ? `${id}-help` : "", problem ? `${id}-problem` : ""].filter(Boolean).join(" ") || undefined, "aria-invalid": problem ? true as const : undefined };
  return (
    <div className="ca-form-field" data-narrow={narrow ? "" : undefined}>
      <label htmlFor={id}>{label}</label>
      {children ? children(field) : <input autoComplete="off" autoCapitalize="none" spellCheck={false} {...input} {...field} className="ca-input" />}
      {help && <small id={`${id}-help`}>{help}</small>}
      {problem && <small id={`${id}-problem`} data-tone="danger">{problem}</small>}
    </div>
  );
}

export function SubmitRow({ hint, problem, busy, busyHint, label, onCancel }: { hint?: ReactNode; problem?: string | null; busy: boolean; busyHint?: string; label: string; onCancel?: () => void }) {
  return (
    <div className="ca-row">
      <span className="ca-row-main">
        <span className="ca-row-hint" data-tone={problem && !busy ? "danger" : undefined} role={problem && !busy ? "alert" : "status"}>{busy ? busyHint : problem ?? hint}</span>
      </span>
      {onCancel && <Pill label={t("common.cancel")} tone="quiet" data-cancel="" onClick={onCancel} />}
      <Pill type="submit" label={label} tone="primary" data-wide="" disabled={busy} aria-busy={busy || undefined} />
    </div>
  );
}

export function Note({ children, tone, ...rest }: { children: ReactNode; tone?: "danger" } & Marks) {
  return <p className="ca-note" data-tone={tone} role={tone ? "alert" : undefined} {...rest}>{children}</p>;
}
