import { useSyncExternalStore } from "react";

import {
  documentFileName, parseSheet, sheetExportCsv, type ChatDocumentCard, type DocumentKind, type DocumentMeta, type DocumentWithContent,
} from "../../../../../../packages/shared/documents";
import { t } from "@/lib/i18n";
import { saveFile } from "@/lib/save-file";
import { visibleMessages, type Bot } from "@/state/store";

export type { ChatDocumentCard, DocumentKind, DocumentMeta, DocumentWithContent };

export const glyphName = (kind: DocumentKind) => (kind === "sheet" ? "sheet.csv" : "page.md");

export function kindLabel(kind: DocumentKind): string {
  return t(kind === "sheet" ? "documents.kind.sheet" : kind === "html" ? "documents.kind.html" : "documents.kind.markdown");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return t("documents.size.bytes", { n: bytes });
  const kb = bytes / 1024;
  return t("documents.size.kb", { n: kb < 10 ? kb.toFixed(1) : Math.round(kb) });
}

export function documentShapeLine(doc: Pick<DocumentMeta, "kind" | "bytes" | "rows" | "columns">): string {
  if (doc.kind === "sheet" && doc.rows !== undefined) {
    return [kindLabel(doc.kind), t(doc.rows === 1 ? "documents.rows.one" : "documents.rows", { n: doc.rows.toLocaleString() }),
      t(doc.columns === 1 ? "documents.columns.one" : "documents.columns", { n: (doc.columns ?? 0).toLocaleString() })].join(" · ");
  }
  return `${kindLabel(doc.kind)} · ${formatBytes(doc.bytes)}`;
}

export async function downloadDocument(doc: Pick<DocumentWithContent, "title" | "kind" | "content">): Promise<void> {
  const body = doc.kind === "sheet" ? ["﻿", sheetExportCsv(parseSheet(doc.content))] : [doc.content];
  const type = doc.kind === "sheet" ? "text/csv;charset=utf-8" : doc.kind === "html" ? "text/html;charset=utf-8" : "text/markdown;charset=utf-8";
  await saveFile(new File(body, documentFileName(doc.title, doc.kind), { type }));
}

export function documentsShownIn(bot: Bot): number {
  return new Set(visibleMessages(bot).flatMap(({ document }) => (document?.botId === bot.id ? [document.id] : []))).size;
}

let opened: { botId: string; id: string } | null = null;
const watchers = new Set<() => void>();

export function setOpenDocument(next: { botId: string; id: string }): void {
  opened = next;
  for (const watch of Array.from(watchers)) watch();
}

export function useOpenDocument(): { botId: string; id: string } | null {
  return useSyncExternalStore(
    (watch) => { watchers.add(watch); return () => { watchers.delete(watch); }; },
    () => opened,
    () => opened,
  );
}
