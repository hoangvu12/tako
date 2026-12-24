import { useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { Icon } from "../Icon";
import { Pill, RowWords, type HintTone } from "./AppRow";
import "./connect-apps.css";

type Marks = Record<`data-${string}`, string | undefined>;

/** A row of an app's page: what it is, then the buttons that act on it. */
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

/** An account with its way out: Disconnect asks once more in the same row, with what it does in place of the address. */
export function AccountRow({ name, hint, tone, leaving, disconnectLabel, busy = false, onDisconnect, children, ...rest }: {
  name: string;
  hint?: string;
  tone?: HintTone;
  leaving: string;
  disconnectLabel: string;
  busy?: boolean;
  onDisconnect: () => Promise<unknown>;
  children?: ReactNode;
} & Marks) {
  const [step, setStep] = useState<"rest" | "asking" | "leaving">("rest");
  const [problem, setProblem] = useState<string | null>(null);
  const out = useRef<HTMLButtonElement>(null);
  const asking = step !== "rest";
  const disconnect = () => {
    setStep("leaving");
    onDisconnect().catch((cause: unknown) => { setStep("rest"); setProblem(friendlyError(cause)); });
  };
  return (
    <ActionRow mark={<AccountMark />} name={name} hint={problem ? <span role="alert">{problem}</span> : asking ? <span role="status">{leaving}</span> : hint}
      tone={problem ? "danger" : asking ? undefined : tone} {...rest}>
      {asking ? <Pill label={t("common.cancel")} tone="quiet" disabled={step === "leaving"} onClick={() => { setStep("rest"); out.current?.focus(); }} /> : children}
      <button ref={out} type="button" className="ca-pill" data-tone={asking ? "danger" : "quiet"} disabled={busy || step === "leaving"} aria-busy={step === "leaving" || undefined} aria-label={disconnectLabel}
        onClick={(event) => {
          setProblem(null);
          if (!asking) setStep("asking");
          else if (event.detail < 2) disconnect();
        }}>
        <span>{t("connectors.disconnect")}</span>
      </button>
    </ActionRow>
  );
}

/** The row that is always there for one more account; `named` asks for its name in place first. */
export function AddRow({ name, hint, value, inputLabel, busy = false, onAdd }: { name: string; hint?: string; value?: string; inputLabel?: string; busy?: boolean; onAdd: (label: string) => void }) {
  const [naming, setNaming] = useState(false);
  const [label, setLabel] = useState("");
  const input = useRef<HTMLInputElement>(null);
  if (!naming) {
    return (
      <button type="button" className="ca-row ca-row-link" disabled={busy} data-add-account="" data-one={hint ? undefined : ""} onClick={() => inputLabel ? setNaming(true) : onAdd("")}>
        <AccountMark add />
        <RowWords name={name} hint={hint} />
        {value && <span className="ca-row-value">{value}</span>}
      </button>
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
      <input ref={input} autoFocus className="ca-input" value={label} maxLength={60} autoComplete="off" spellCheck={false} placeholder={t("connectApps.addAccount.name")} aria-label={inputLabel} onChange={(event) => setLabel(event.target.value)} />
      <Pill label={t("common.cancel")} tone="quiet" onClick={stop} />
      <Pill type="submit" label={t("connectors.action.continue")} tone="primary" />
    </form>
  );
}

/** A labelled field of a form in a card; `narrow` shares the line with the field before it. */
export function FormField({ label, help, problem, narrow = false, id: given, children, ...input }: {
  label: string;
  help?: ReactNode;
  problem?: string;
  narrow?: boolean;
  /** The control, when it is not a one-line input. */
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

/** The last row of a form: what happens on the way, or why it didn't, and the button that sends it. */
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
