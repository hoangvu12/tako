import type { ReactNode } from "react";
import { Check, Download, Eye, LoaderCircle, RotateCcw } from "@/icons";
import { Pressable } from "@/components/atoms/Pressable";
import { MessageFolderFiles } from "@/components/organisms/attachments/FolderFiles";
import { OutsideWorkspaceFile } from "@/components/organisms/attachments/OutsideWorkspaceFile";
import { saveFailureText, useLocalFileSave } from "@/components/organisms/attachments/use-file-save";
import type { MessageAttachmentContext } from "@/components/organisms/attachments/message-file";
import { SaveIconButton, useFilePreview } from "@/components/organisms/attachments/HtmlFilePreview";
import { t } from "@/lib/i18n";
import { fileName } from "./markdown-addresses";

// Security: no href at all, since an <a href="file://…"> reaches setWindowOpenHandler on a middle or modifier click,
// which calls shell.openExternal without main's containment check.
export function LocalFileButtonWithoutHref({ filePath, name, children, message }: { filePath: string; name?: string; children?: ReactNode; message?: MessageAttachmentContext }) {
  const save = useLocalFileSave(filePath, name, message);
  const preview = useFilePreview(filePath, name ?? fileName(filePath), message);
  if (!message) {
    return <span className="break-words text-ink-secondary">{children}</span>;
  }
  const label = save.state === "saving"
    ? t("settings.profile.saving")
    : save.state === "saved"
      ? t("common.saved")
      : save.state === "failed"
        ? t("chat.retry")
        : null;

  return (
    <span dir="ltr" className="inline-flex flex-wrap items-center gap-x-1.5 [unicode-bidi:isolate]">
      {preview.opens
        && <SaveIconButton name={name ?? fileName(filePath)} save={save} retryable={save.state === "failed" && !save.outsideWorkspace} />}
      <Pressable
        onClick={preview.opens ? preview.show : () => void save.save()}
        disabled={!preview.opens && save.state === "saving"}
        title={preview.opens ? preview.label : t("chat.markdown.saveCopy")}
        className="inline-flex items-center gap-1 break-words text-start text-accent underline decoration-accent/40 hover:decoration-accent disabled:cursor-wait"
      >
        {children}
        {preview.opens ? (
          <Eye size={12} className="shrink-0" aria-hidden="true" />
        ) : save.state === "saving" ? (
          <LoaderCircle size={12} className="shrink-0 animate-spin" aria-hidden="true" />
        ) : save.state === "saved" ? (
          <Check size={12} className="shrink-0 text-success" aria-hidden="true" />
        ) : save.state === "failed" ? (
          !save.outsideWorkspace && <RotateCcw size={12} className="shrink-0" aria-hidden="true" />
        ) : (
          <Download size={12} className="shrink-0" aria-hidden="true" />
        )}
      </Pressable>
      {label && (
        <span
          role={save.state === "failed" ? "alert" : "status"}
          title={save.state === "saved" ? save.savedTo : undefined}
          className={`text-[12px] ${save.state === "saved" ? "text-success" : save.state === "failed" ? "text-danger" : "text-ink-secondary"}`}
        >
          {save.state === "failed" ? saveFailureText(save) : label}
        </span>
      )}
      {save.state === "failed" && save.outsideWorkspace && (
        <span className="inline-flex flex-wrap items-center gap-x-1.5 text-[12px]">
          <OutsideWorkspaceFile filePath={filePath} />
        </span>
      )}
      {save.folder && <MessageFolderFiles folderPath={filePath} listing={save.folder} message={message} />}
      {preview.dialog}
    </span>
  );
}
