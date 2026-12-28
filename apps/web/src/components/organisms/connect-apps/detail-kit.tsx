import { useId, useRef, useState, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { ConfirmPage } from "@/mobile/sheets/ConfirmPage";
import { NamePage } from "@/mobile/sheets/NamePage";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { TextField, type TextFieldProps } from "@/components/atoms/TextField";
import { Icon } from "@/components/atoms/icons/Icon";
import { RowWords, type HintTone } from "./AppRow";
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
  const asking = !phone && step !== "rest";
  const said = asking && leaving;
  const wholeQuestion = [leaving, tip].filter(Boolean).join(" ");
  const disconnect = () => {
    setStep("leaving");
    return onDisconnect().then(() => true, (cause: unknown) => {
      setStep(phone ? "asking" : "rest");
      setProblem(friendlyError(cause));
      return false;
    });
  };
  const stay = () => { setStep("rest"); setProblem(null); };
  const row = (
    <ActionRow mark={<AccountMark />} name={name} hint={problem && step === "rest" ? <span role="alert">{problem}</span> : said ? <span role="status">{said}</span> : hint}
      tone={problem && step === "rest" ? "danger" : said ? undefined : tone} data-one={undefined} data-account-row="" {...rest}>
      {asking ? <Button look="quiet" size="row" disabled={step === "leaving"} onClick={() => { stay(); out.current?.focus(); }}>{t("common.cancel")}</Button> : children}
      <Button ref={out} look={asking ? "danger" : "quiet"} size="row" disabled={busy} busy={step === "leaving"} aria-label={disconnectLabel}
        onClick={(event) => {
          setProblem(null);
          if (!asking) setStep("asking");
          else if (event.detail < 2) void disconnect();
        }}>
        {t("connectors.disconnect")}
      </Button>
    </ActionRow>
  );
  if (!phone) return row;
  return (
    <>
      {row}
      <ConfirmPage open={step !== "rest"} title={t("connectors.disconnect")} heading={disconnectLabel} body={wholeQuestion} action={t("connectors.disconnect")} errorMessage={problem ?? undefined}
        onConfirm={disconnect} onCancel={stay} />
    </>
  );
}

export function AddRow({ name, hint, inputLabel, maxLength = 60, busy = false, onAdd }: { name: string; hint?: string; inputLabel?: string; maxLength?: number; busy?: boolean; onAdd: (label: string) => void }) {
  const [naming, setNaming] = useState(false);
  const [label, setLabel] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const phone = phoneApp();
  const placeholder = t("connectApps.addAccount.name");
  const start = () => { if (inputLabel) setNaming(true); else onAdd(""); };
  if (!naming || phone) {
    return (
      <>
        <Pressable className="ca-row ca-row-link" disabled={busy} data-add-account="" data-one={hint ? undefined : ""} onClick={start}>
          <AccountMark add />
          <RowWords name={name} hint={hint} />
        </Pressable>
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
      <TextField ref={input} autoFocus className="flex-1" value={label} maxLength={maxLength} autoComplete="off" spellCheck={false} placeholder={placeholder} aria-label={inputLabel} onValueChange={setLabel} />
      <Button look="quiet" size="row" onClick={stop}>{t("common.cancel")}</Button>
      <Button type="submit" look="primary" size="row">{t("connectors.action.continue")}</Button>
    </form>
  );
}

export interface FormFieldControl { id: string; "aria-describedby"?: string; wrong: boolean }

export function FormField({ label, help, problem, narrow = false, id: given, children = (control) => <TextField {...input} {...control} value={value} autoComplete="off" autoCapitalize="none" spellCheck={false} onValueChange={(value) => onChange?.({ target: { value } })} />, value = "", onChange, ...input }: {
  label: string;
  help?: ReactNode;
  problem?: string;
  narrow?: boolean;
  id?: string;
  children?: (control: FormFieldControl) => ReactNode;
  onChange?: (event: { target: { value: string } }) => void;
} & Partial<Pick<TextFieldProps, "type" | "inputMode" | "dir" | "value">>) {
  const own = useId();
  const id = given ?? own;
  return (
    <div className="ca-form-field" data-narrow={narrow ? "" : undefined}>
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-describedby": [help ? `${id}-help` : "", problem ? `${id}-problem` : ""].filter(Boolean).join(" ") || undefined, wrong: Boolean(problem) })}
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
      {onCancel && <Button look="quiet" size="row" data-cancel="" onClick={onCancel}>{t("common.cancel")}</Button>}
      <Button type="submit" look="primary" size="row" busy={busy} className="min-w-[124px]">{label}</Button>
    </div>
  );
}

export function Note({ children, tone, ...rest }: { children: ReactNode; tone?: "danger" } & Marks) {
  return <p className="ca-note" data-tone={tone} role={tone ? "alert" : undefined} {...rest}>{children}</p>;
}
