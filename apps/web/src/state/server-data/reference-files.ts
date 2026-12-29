import { useState } from "react";

import { useSettledText } from "@/lib/use-settled-text";
import type { ReferenceFile } from "../../../../../packages/shared/references";
import { snapshotArrays } from "../api";
import type { Read } from "./read";
import type { Bot } from "../store";
import { useReadAhead } from "./read-ahead";
import { useRead } from "./use-read";

const FILES_ON_DISK_SEND_NO_EVENT_MS = 60_000;
const TYPING_PAUSE_MS = 150;
const NONE: ReferenceFile[] = [];

const filesOf = (threadId: string, query: string, folder: string | undefined): Read<{ files: ReferenceFile[] }> => ({
  path: `/api/threads/${encodeURIComponent(threadId)}/reference-files?q=${encodeURIComponent(query)}`,
  due: { afterMs: FILES_ON_DISK_SEND_NO_EVENT_MS },
  answer: (body) => snapshotArrays(body as { files: ReferenceFile[] }, "files"),
  workedOutFrom: folder,
  ...(query ? { neverRemembered: true } : {}),
});

export interface OfferedFiles {
  files: ReferenceFile[];
  failed: boolean;
  askAgain(): Promise<void>;
}

export function useReferenceFilesAhead(bot: Bot | undefined, isTyping: boolean): void {
  useReadAhead(bot ?? {}, bot && isTyping ? filesOf(bot.threadId, "", bot.cwd ?? undefined) : null);
}

export function useReferenceFiles(threadId: string, typed: string | null, folder: string | undefined): OfferedFiles {
  const query = useSettledText(typed?.trim() ?? "", TYPING_PAUSE_MS);
  const isWanted = typed !== null && threadId !== "";
  const { value, failed, askAgain } = useRead(isWanted ? filesOf(threadId, query, folder) : null);
  const [last, setLast] = useState<{ threadId: string; files: ReferenceFile[] } | null>(null);
  if (value && (last?.files !== value.files || last.threadId !== threadId)) setLast({ threadId, files: value.files });
  const files = value?.files ?? (last?.threadId === threadId ? last.files : undefined);
  return { files: (isWanted && files) || NONE, failed, askAgain };
}
