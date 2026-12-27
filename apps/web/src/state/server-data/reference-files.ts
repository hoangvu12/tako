import { useState } from "react";

import { useSettledText } from "@/lib/use-settled-text";
import type { ReferenceFile } from "../../../../../packages/shared/references";
import { snapshotArrays } from "../api";
import type { Read } from "./read";
import { useRead } from "./use-read";

const FILES_ON_DISK_SEND_NO_EVENT_MS = 60_000;
const TYPING_PAUSE_MS = 150;
const NONE: ReferenceFile[] = [];

const filesOf = (threadId: string, query: string): Read<{ files: ReferenceFile[] }> => ({
  path: `/api/threads/${encodeURIComponent(threadId)}/reference-files?q=${encodeURIComponent(query)}`,
  due: { afterMs: FILES_ON_DISK_SEND_NO_EVENT_MS },
  answer: (body) => snapshotArrays(body as { files: ReferenceFile[] }, "files"),
  ...(query ? { neverRemembered: true } : {}),
});

export interface OfferedFiles {
  files: ReferenceFile[];
  isWaiting: boolean;
  failed: boolean;
  askAgain(): Promise<void>;
}

export function useReferenceFiles(threadId: string, typed: string | null): OfferedFiles {
  const query = useSettledText(typed?.trim() ?? "", TYPING_PAUSE_MS);
  const isWanted = typed !== null && threadId !== "";
  const { value, failed, askAgain } = useRead(isWanted ? filesOf(threadId, query) : null);
  const [last, setLast] = useState<{ threadId: string; files: ReferenceFile[] } | null>(null);
  if (value && (last?.files !== value.files || last.threadId !== threadId)) setLast({ threadId, files: value.files });
  const files = value?.files ?? (last?.threadId === threadId ? last.files : undefined);
  return { files: (isWanted && files) || NONE, isWaiting: isWanted && !files && !failed, failed, askAgain };
}
