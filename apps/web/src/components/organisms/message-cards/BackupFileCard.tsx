import type { WireMessage } from "../../../../../../packages/shared/wire";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/lib/format-bytes";
import { t } from "@/lib/i18n";
import { Download } from "@/icons";
import { FileGlyph } from "@/components/organisms/attachments/AttachmentPreview";

export function BackupFileCard({ threadId, backup }: { threadId: string; backup: NonNullable<WireMessage["backup"]> }) {
  const words = (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-[14px] font-medium leading-5 text-ink">{backup.name}</span>
      <span className="truncate text-[13px] leading-[18px] text-ink-secondary">{backup.gone ? t("attach.unavailable") : formatBytes(backup.bytes)}</span>
    </span>
  );
  const look = "chat-file-card mt-2 flex h-[72px] w-[354px] max-w-full items-center gap-[14px] rounded-[22px] bg-composer px-5";
  if (backup.gone) return <div className={cn(look, "opacity-60")}><FileGlyph name={backup.name} />{words}</div>;
  return (
    <a href={`/api/chat-backup/${encodeURIComponent(backup.id)}?threadId=${encodeURIComponent(threadId)}`} download={backup.name} title={t("attach.downloadAria", { name: backup.name })}
      className={cn(look, "focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-focus")}>
      <FileGlyph name={backup.name} />{words}
      <Download size={16} className="shrink-0 text-ink-secondary" aria-hidden="true" />
    </a>
  );
}
