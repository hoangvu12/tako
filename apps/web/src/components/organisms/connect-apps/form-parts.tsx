import { useId, type FormEvent, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { FIELD_LABEL } from "@/components/atoms/field-look";
import { Problem } from "@/components/molecules/Problem";
import { fieldRowCls, HintOrError, rowCls, rowEndCls, rowHintCls } from "@/components/molecules/Row";

export function RowForm({ children, onSubmit, ...rest }: { children: ReactNode; noValidate?: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <form {...rest} className="flex flex-col gap-(--group-gap,0px)" onSubmit={(event) => { event.preventDefault(); onSubmit(event); }}>{children}</form>;
}

export const Fields = ({ children }: { children: ReactNode }) => <div className={cn(fieldRowCls, "gap-3")}>{children}</div>;

export interface FormFieldControl { id: string; "aria-describedby"?: string; wrong: boolean }

export function FormField({ label, help, problem, id: given, children }: {
  label: string;
  help?: ReactNode;
  problem?: string;
  id?: string;
  children: (control: FormFieldControl) => ReactNode;
}) {
  const own = useId();
  const id = given ?? own;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={FIELD_LABEL}>{label}</label>
      {children({ id, "aria-describedby": [help ? `${id}-help` : "", problem ? `${id}-problem` : ""].filter(Boolean).join(" ") || undefined, wrong: Boolean(problem) })}
      {help && <p id={`${id}-help`} className={cn(rowHintCls, "m-0 px-2.5 wrap-anywhere drawer:px-(--field-x,16px)")}>{help}</p>}
      <Problem id={`${id}-problem`}>{problem}</Problem>
    </div>
  );
}

export function SubmitRow({ hint, problem, busy, busyHint, label, onCancel }: { hint?: ReactNode; problem?: string | null; busy: boolean; busyHint: string; label: string; onCancel?: () => void }) {
  return (
    <div className={cn(rowCls, "flex-wrap")}>
      <div className={cn(rowHintCls, "min-w-0 flex-1 max-sm:basis-36")}>
        {problem && !busy ? <HintOrError centred hint={hint} error={problem} /> : <span role="status">{busy ? busyHint : hint}</span>}
      </div>
      <div className={rowEndCls}>
        {onCancel && <Button look="quiet" size="row" data-cancel="" onClick={onCancel}>{t("common.cancel")}</Button>}
        <Button type="submit" look="primary" size="row" busy={busy} className="min-w-[124px]">{label}</Button>
      </div>
    </div>
  );
}
