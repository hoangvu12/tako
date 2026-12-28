import { Button } from "@/components/atoms/Button";
import { Spinner } from "@/components/atoms/Spinner";
import { t } from "@/lib/i18n";
import { fileGone } from "./message-file";

export type PreviewError = "gone" | "size" | "load";

export function previewErrorOf(reason: unknown): PreviewError {
  if (fileGone(reason)) return "gone";
  return reason instanceof Error && reason.message === "size" ? "size" : "load";
}

export function PreviewTrouble({ line, onRetry }: { line: string; onRetry?: () => void }) {
  return (
    <div className="p-8 text-center text-body">
      <p role="alert" className="mb-3 text-ink-secondary">{line}</p>
      {onRetry && <Button onClick={onRetry}>{t("chat.retry")}</Button>}
    </div>
  );
}

export function PreviewLoading({ line }: { line: string }) {
  return <div role="status" className="flex items-center justify-center gap-2 p-12 text-body text-ink-secondary"><Spinner size="icon" />{line}</div>;
}
