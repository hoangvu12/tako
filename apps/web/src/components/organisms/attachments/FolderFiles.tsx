import { Pressable } from "@/components/atoms/Pressable";
import { Spinner } from "@/components/atoms/Spinner";
import { Check, FileText } from "@/icons";
import { t } from "@/lib/i18n";
import type { MessageAttachmentContext } from "./message-file";
import { useLocalFileSave, type MessageFolderListing } from "./use-file-save";
import { Problem } from "@/components/molecules/Problem";

export function folderFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round(bytes / (1024 * 102.4)) / 10} MB`;
}

function MessageFolderFile({ folderPath, name, bytes, message }: {
  folderPath: string;
  name: string;
  bytes: number;
  message: MessageAttachmentContext;
}) {
  const save = useLocalFileSave(folderPath, name, message, name);
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-1.5">
      <Pressable
        onClick={() => void save.save()}
        busy={save.state === "saving"}
        aria-label={t("attach.saveAria", { name })}
        className="inline-flex min-h-8 min-w-0 items-center gap-1 break-all rounded-square text-start text-accent underline decoration-accent/40 ready:hover:decoration-accent"
      >
        {save.state === "saving" ? (
          <Spinner size="note" />
        ) : save.state === "saved" ? (
          <Check size={12} className="shrink-0 text-success" aria-hidden="true" />
        ) : (
          <FileText size={12} className="shrink-0" aria-hidden="true" />
        )}
        {name}
      </Pressable>
      <span className="text-ink-secondary">{folderFileSize(bytes)}</span>
      <Problem at="sentence">{save.state === "failed" && save.reason}</Problem>
    </li>
  );
}

export function MessageFolderFiles({ folderPath, listing, message }: {
  folderPath: string;
  listing: MessageFolderListing;
  message: MessageAttachmentContext;
}) {
  return (
    <span dir="ltr" className="block w-full text-small leading-[inherit] [unicode-bidi:isolate]">
      {listing.entries.length === 0 ? (
        <span className="text-ink-secondary">{t("attach.folderEmpty")}</span>
      ) : (
        <ul aria-label={t("attach.folderFilesAria", { name: listing.name })} className="flex flex-col gap-0.5 ps-1">
          {listing.entries.map((entry) => (
            <MessageFolderFile key={entry.name} folderPath={folderPath} name={entry.name} bytes={entry.bytes} message={message} />
          ))}
        </ul>
      )}
      {listing.truncated && <span className="text-ink-secondary">{t("attach.folderTruncated")}</span>}
    </span>
  );
}
