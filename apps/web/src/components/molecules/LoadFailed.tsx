import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { rowCls, rowHintCls } from "./Row";
import { LabelAction } from "./RowGroup";
import { EmptyNote } from "./EmptyNote";

interface Asked { value?: unknown; failed: boolean; askAgain: () => unknown }

const TWO_LINES = "min-h-12";

function TryAgain({ askAgain, disabled }: { askAgain: () => unknown; disabled?: boolean }) {
  const [asking, setAsking] = useState(false);
  const ask = async () => {
    setAsking(true);
    try { await askAgain(); } finally { setAsking(false); }
  };
  return <Button size="row" busy={asking} disabled={disabled} onClick={() => void ask()}>{t("common.tryAgain")}</Button>;
}

export function LoadFailed({ children = t("common.loadFailed"), askAgain, disabled }: { children?: ReactNode; askAgain: () => unknown; disabled?: boolean }) {
  return (
    <div className={rowCls}>
      <span role="alert" data-row-note="" className={cn(rowHintCls, "min-w-0 flex-1 wrap-anywhere")}>{children}</span>
      <TryAgain askAgain={askAgain} disabled={disabled} />
    </div>
  );
}

export function PageNotLoaded({ children, askAgain, ...rest }: { title?: ReactNode; children: ReactNode; askAgain: () => unknown; className?: string; "data-panel-empty"?: string }) {
  return <EmptyNote role="alert" {...rest} action={<TryAgain askAgain={askAgain} />}>{children}</EmptyNote>;
}

export function Waiting({ lines = 1 }: { lines?: 1 | 2 }) {
  return <div aria-busy="true" className={cn(rowCls, lines === 2 && TWO_LINES)} />;
}

export function UntilLoaded({ of: { failed, askAgain }, failure, lines = 1 }: { of: Asked; failure?: ReactNode; lines?: 1 | 2 }) {
  return failed ? <LoadFailed askAgain={askAgain}>{failure}</LoadFailed> : <Waiting lines={lines} />;
}

export function NotRefreshed({ of: { value, failed, askAgain } }: { of: Asked }) {
  return value !== null && failed && <LabelAction data-not-refreshed="" onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction>;
}
