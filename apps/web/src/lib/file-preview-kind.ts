import { tableDelimiter } from "./table-data";

export function isHtmlFile(name: string): boolean {
  return /\.html?$/i.test(name);
}

export type FilePreviewKind = "html" | "markdown" | "text" | "pdf" | "table";

/** A file a bot sends that opens in a preview first, where it can still be saved; any other file saves at once. */
export function filePreviewKind(name: string): FilePreviewKind | null {
  if (isHtmlFile(name)) return "html";
  if (/\.(md|markdown)$/i.test(name)) return "markdown";
  if (/\.(txt|log|json|ya?ml)$/i.test(name)) return "text";
  if (/\.pdf$/i.test(name)) return "pdf";
  if (tableDelimiter(name)) return "table";
  return null;
}
