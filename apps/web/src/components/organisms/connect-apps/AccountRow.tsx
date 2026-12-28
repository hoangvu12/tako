import { useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { Button } from "@/components/atoms/Button";
import { TextField } from "@/components/atoms/TextField";
import { Icon } from "@/components/atoms/icons/Icon";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { ItemRow, NavRow, rowCls, rowEndCls, RowMark } from "@/components/molecules/Row";
import { NamePage } from "@/mobile/sheets/NamePage";

type Marks = Record<`data-${string}`, string | undefined>;

export function AccountMark({ add = false }: { add?: boolean }) {
  return (
    <span className={cn("flex size-(--row-mark,32px) shrink-0 items-center justify-center rounded-full text-ink-secondary", add ? "border border-dashed border-hairline" : "bg-fill")}>
      <Icon name={add ? "plus" : "person"} size={16} />
    </span>
  );
}

export function AccountRow({ name, hint, warns = false, error, leaving, tip = "", disconnectLabel, busy = false, onDisconnect, children, ...rest }: {
  name: string;
  hint?: string;
  warns?: boolean;
  error?: string | null;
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
      setStep("rest");
      setProblem(friendlyError(cause));
      return false;
    });
  };
  const stay = () => { setStep("rest"); setProblem(null); };
  const row = (
    <ItemRow data-account-row="" {...rest} leading={<AccountMark />} title={name} error={said ? undefined : (step === "rest" && problem) || error}
      hint={said ? <span role="status">{said}</span> : warns ? <span className="text-warning">{hint}</span> : hint}>
      {asking ? <Button look="quiet" size="row" disabled={step === "leaving"} onClick={() => { stay(); out.current?.focus(); }}>{t("common.cancel")}</Button> : children}
      <Button ref={out} look={asking ? "danger" : "quiet"} size="row" disabled={busy} busy={step === "leaving"} aria-label={disconnectLabel}
        onClick={(event) => {
          setProblem(null);
          if (!asking) setStep("asking");
          else if (event.detail < 2) void disconnect();
        }}>
        {t("connectors.disconnect")}
      </Button>
    </ItemRow>
  );
  if (!phone) return row;
  return (
    <>
      {row}
      <ConfirmDialog open={step !== "rest"} title={disconnectLabel} body={wholeQuestion} confirmLabel={t("connectors.disconnect")} pending={step === "leaving"}
        onConfirm={() => void disconnect()} onCancel={stay} />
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
        <NavRow drill={false} data-add-account="" leading={<AccountMark add />} title={name} hint={hint} disabled={busy} onClick={start} />
        {phone && inputLabel && <NamePage open={naming} title={name} label={inputLabel} placeholder={placeholder} maxLength={maxLength} action={t("connectors.action.continue")} onSave={async (given) => { setNaming(false); onAdd(given); return "saved"; }} onCancel={() => setNaming(false)} />}
      </>
    );
  }
  const stop = () => { setNaming(false); setLabel(""); };
  return (
    <form className={cn(rowCls, "flex-wrap")} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); stop(); } }} onSubmit={(event) => {
      event.preventDefault();
      const given = label.trim();
      if (!given) { input.current?.focus(); return; }
      onAdd(given);
      stop();
    }}>
      <RowMark><AccountMark add /></RowMark>
      <TextField ref={input} autoFocus className="min-w-40 flex-1" value={label} maxLength={maxLength} autoComplete="off" spellCheck={false} placeholder={placeholder} aria-label={inputLabel} onValueChange={setLabel} />
      <div className={rowEndCls}>
        <Button look="quiet" size="row" onClick={stop}>{t("common.cancel")}</Button>
        <Button type="submit" look="primary" size="row">{t("connectors.action.continue")}</Button>
      </div>
    </form>
  );
}
