import {
  documentFileName, parseSheet, sheetExportCsv, type ChatDocumentCard, type DocumentKind, type DocumentMeta, type DocumentWithContent,
} from "../../../../../../packages/shared/documents";
import { formatBytes } from "@/lib/format-bytes";
import { t } from "@/lib/i18n";
import { saveFile } from "@/lib/save-file";

export type { ChatDocumentCard, DocumentKind, DocumentMeta, DocumentWithContent };

export const glyphName = (kind: DocumentKind) => (kind === "sheet" ? "sheet.csv" : "page.md");

export function kindLabel(kind: DocumentKind): string {
  return t(kind === "sheet" ? "documents.kind.sheet" : kind === "html" ? "documents.kind.html" : "documents.kind.markdown");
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
