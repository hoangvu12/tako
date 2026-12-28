import { Button } from "@/components/atoms/Button";
import { Spinner } from "@/components/atoms/Spinner";
import { Check, Download } from "@/icons";
import { t } from "@/lib/i18n";
import { fileGone, type MessageAttachmentContext } from "./message-file";
import { saveFailureText, useLocalFileSave } from "./use-file-save";

export type PreviewError = "gone" | "size" | "load";

export function previewErrorOf(reason: unknown): PreviewError {
  if (fileGone(reason)) return "gone";
  return reason instanceof Error && reason.message === "size" ? "size" : "load";
}

export function PreviewTrouble({ error, line, onRetry, path, name, message }: { error: string; line: string; onRetry: () => void; path: string; name: string; message: MessageAttachmentContext }) {
  const save = useLocalFileSave(path, name, message);
  return (
    <div className="p-8 text-center text-body">
      <p role="alert" className="mb-3 text-ink-secondary">{line}</p>
      {error === "size" && (
        <Button icon={save.state === "saved" ? <Check /> : <Download />} busy={save.state === "saving"} aria-label={t("attach.saveAria", { name })} onClick={() => void save.save()}>
          {t(save.state === "saved" ? "common.saved" : "chat.markdown.saveCopy")}
        </Button>
      )}
      {error !== "size" && error !== "gone" && <Button onClick={onRetry}>{t("chat.retry")}</Button>}
      {save.state === "failed" && <p role="alert" className="mt-3 text-small text-danger">{saveFailureText(save)}</p>}
    </div>
  );
}

export function PreviewLoading({ line }: { line: string }) {
  return <div role="status" className="flex items-center justify-center gap-2 p-12 text-body text-ink-secondary"><Spinner size="icon" />{line}</div>;
}
