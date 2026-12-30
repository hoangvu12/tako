import { Pressable } from "@/components/atoms/Pressable";
import { Spinner } from "@/components/atoms/Spinner";
import { Check, Download, Eye, FileText, RotateCcw } from "@/icons";
import { cn } from "@/lib/cn";
import type { TranscriptFileAttachment } from "@/lib/composer-attachments";
import { formatBytes } from "@/lib/format-bytes";
import { t } from "@/lib/i18n";
import { FileGlyph } from "./FileGlyph";
import { MessageFolderFiles } from "./FolderFiles";
import { chipNameAction, SaveIconButton, useFilePreview } from "./HtmlFilePreview";
import type { MessageAttachmentContext } from "./message-file";
import { OutsideWorkspaceFile } from "./OutsideWorkspaceFile";
import { saveFailureText, useLocalFileSave } from "./use-file-save";

function FileCard({ file, message, save, preview, className }: {
  file: TranscriptFileAttachment;
  message: MessageAttachmentContext;
  save: ReturnType<typeof useLocalFileSave>;
  preview: ReturnType<typeof useFilePreview>;
  className?: string;
}) {
  const failed = save.state === "failed";
  const dot = file.name.lastIndexOf(".");
  const base = dot > 0 ? file.name.slice(0, dot) : file.name;
  const ext = dot > 0 ? file.name.slice(dot) : "";
  const kind = save.folder ? t("projects.folder") : ext.slice(1).toUpperCase() || t("attach.file");
  const meta = save.state === "saving" ? t("attach.downloading") : save.state === "saved" ? t("attach.downloaded") : failed ? saveFailureText(save) : file.bytes ? `${kind} · ${formatBytes(file.bytes)}` : kind;
  return <>
    <section data-file-card="" className={cn("chat-file-card relative flex min-h-[72px] w-[354px] max-w-full items-center gap-[14px] rounded-tile bg-composer px-5 py-3", className)}
      title={save.state === "saved" && save.savedTo ? t("attach.savedTo", { path: save.savedTo }) : file.name}>
      <Pressable {...chipNameAction(preview, save, file.name)} className="absolute inset-0 rounded-tile" />
      <FileGlyph name={file.name} />
      <span className="pointer-events-none flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 text-body font-medium text-ink"><span className="min-w-0 truncate">{base}</span><span className="shrink-0">{ext}</span></span>
        <span role={failed ? "alert" : save.state === "idle" ? undefined : "status"} className={cn("text-label", failed ? "text-danger" : "truncate text-ink-secondary")}>{meta}</span>
      </span>
      <span className="relative flex shrink-0">
        {preview.opens && <SaveIconButton name={file.name} save={save} />}
      </span>
      {preview.dialog}
    </section>
    {failed && save.outsideWorkspace && <div className="flex max-w-full flex-wrap items-center gap-x-1.5 text-small leading-[inherit] text-ink-secondary"><OutsideWorkspaceFile filePath={file.path} /></div>}
    {save.folder && <MessageFolderFiles folderPath={file.path} listing={save.folder} message={message} />}
  </>;
}

export function AttachedFileChip({ file, message, linked = false, card = false, className }: {
  file: TranscriptFileAttachment;
  message?: MessageAttachmentContext;
  linked?: boolean;
  card?: boolean;
  className?: string;
}) {
  const save = useLocalFileSave(file.path, file.name, message);
  const preview = useFilePreview(file.path, file.name, message);
  const failed = save.state === "failed";
  if (card && message && (file.private || linked)) return <FileCard file={file} message={message} save={save} preview={preview} className={className} />;
  if (!message || (!file.private && !linked)) {
    return (
      <div title={t("attach.legacyFile", { name: file.name })} className={cn("flex max-w-[280px] items-center gap-2 overflow-hidden rounded-lg border border-transparent bg-inset/70 px-2.5 py-2 text-small leading-[inherit] text-ink-secondary", className)}>
        <FileText size={14} className="shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-ink">{file.name}</span>
        <span className="text-note leading-[inherit]">{t("attach.unavailable")}</span>
      </div>
    );
  }
  return (
    <div
      title={save.state === "saved" && save.savedTo ? t("attach.savedTo", { path: save.savedTo }) : file.name}
      className={cn("max-w-[280px] overflow-hidden rounded-lg border border-transparent bg-inset/70 text-small leading-[inherit] text-ink-secondary", className)}
    >
      <div className="flex items-center pe-1">
        <Pressable
          {...chipNameAction(preview, save, file.name)}
          className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-start transition-colors ready:hover:bg-raised/70"
        >
          <FileText size={14} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-ink">{file.name}</span>
          {preview.opens ? <Eye size={13} className="shrink-0" /> : save.state === "saving" ? (
            <Spinner size="text" />
          ) : save.state === "saved" ? (
            <Check size={13} className="shrink-0 text-success" />
          ) : failed ? (
            save.retryable && <RotateCcw size={13} className="shrink-0 text-danger" />
          ) : (
            <Download size={13} className="shrink-0" />
          )}
        </Pressable>
        {preview.opens && <SaveIconButton name={file.name} save={save} />}
        {preview.dialog}
      </div>
      {save.state !== "idle" && (
        <div
          role={failed ? "alert" : "status"}
          className={cn(
            "border-t border-transparent px-2.5 py-1.5 text-note leading-[inherit]",
            failed ? "text-danger" : save.state === "saved" ? "text-success" : "text-ink-secondary",
          )}
        >
          {save.state === "saving"
            ? t("attach.downloading")
            : save.state === "saved"
              ? t("attach.downloaded")
              : saveFailureText(save)}
          {failed && save.outsideWorkspace && (
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5">
              <OutsideWorkspaceFile filePath={file.path} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
