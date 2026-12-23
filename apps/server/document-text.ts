import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { whichOnPath } from "./bot-box/detect.ts";
import { documentWorkerReply, DocumentWorkerError } from "./document-worker.ts";
import type { OfficeTextReply } from "./office-text.worker.ts";
import { PDF_TEXT_LIMITS } from "./pdf-text-contract.ts";
import { pdfText, PdfTextError } from "./pdf-text.ts";

const run = promisify(execFile);

export const DOCUMENT_EXTENSIONS: ReadonlySet<string> = new Set([".pdf", ".docx", ".xlsx", ".pptx", ".odt", ".ods", ".odp"]);
const OFFICE_READ_MS = 20_000;
const OFFICE_HEAP_MB = 512;
/** pdf.js's own cap, so every format stops at the same size. */
export const DOCUMENT_TEXT_MAX_BYTES = PDF_TEXT_LIMITS.textBytes;

export class DocumentTextError extends Error {
  readonly scanned: boolean;
  constructor(message: string, scanned = false) {
    super(message);
    this.scanned = scanned;
  }
}

const SCANNED = "The PDF has no readable text. Pass page images for a scanned document.";
const UNREADABLE = "That file could not be read. Try a valid, unlocked copy.";
const TOO_MUCH = "The file has too much in it to read here. Split it into smaller files.";

/** Poppler is on Homebrew's and the usual Linux paths even when an app's PATH leaves them out. */
function poppler(tool: "pdftotext" | "pdftoppm"): string | null {
  const extra = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"].join(process.platform === "win32" ? ";" : ":");
  return whichOnPath(tool, { PATH: `${process.env.PATH ?? ""}${process.platform === "win32" ? ";" : ":"}${extra}` });
}

/** pdf.js and the ZIP reader take files by path; the bytes go to a private temporary folder for them. */
async function inTemporaryFile<T>(bytes: Buffer, extension: string, use: (path: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "dusk-document-"));
  try {
    const path = join(folder, `document${extension}`);
    await writeFile(path, bytes, { mode: 0o600 });
    return await use(path);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function pdftotext(bytes: Buffer): Promise<string | null> {
  const tool = poppler("pdftotext");
  if (!tool) return null;
  try {
    return await inTemporaryFile(bytes, ".pdf", async (path) => {
      const { stdout } = await run(tool, ["-layout", "-enc", "UTF-8", "-q", path, "-"], { timeout: PDF_TEXT_LIMITS.timeoutMs, maxBuffer: DOCUMENT_TEXT_MAX_BYTES * 4 });
      return stdout.trim() ? stdout : null;
    });
  } catch {
    return null;
  }
}

async function officeText(bytes: Buffer, extension: string, signal?: AbortSignal): Promise<string> {
  let reply: OfficeTextReply;
  try {
    reply = await inTemporaryFile(bytes, extension, (path) =>
      documentWorkerReply<OfficeTextReply>("office-text", { workerData: { path, extension }, heapMb: OFFICE_HEAP_MB, readMs: OFFICE_READ_MS, signal }));
  } catch (error) {
    if (!(error instanceof DocumentWorkerError)) throw new DocumentTextError(UNREADABLE);
    throw new DocumentTextError(error.why === "cancelled" ? "Reading the file was cancelled." : TOO_MUCH);
  }
  if ("error" in reply) throw new DocumentTextError(reply.error === "large" ? TOO_MUCH : UNREADABLE);
  if (!reply.text) throw new DocumentTextError("The file has no readable text.");
  return reply.text;
}

export function refuseLargeDocument(size: number): void {
  if (size > PDF_TEXT_LIMITS.fileBytes) throw new DocumentTextError("The file is over 25 MB. Split it into smaller files.");
}

/** A document's text from its bytes and extension, or a DocumentTextError in words a bot can pass on; `scanned` marks a
 * PDF with no text layer. */
export async function documentText(bytes: Buffer, extension: string, signal?: AbortSignal): Promise<string> {
  if (!DOCUMENT_EXTENSIONS.has(extension)) throw new DocumentTextError("That is not a PDF, Word, Excel, PowerPoint or OpenDocument file.");
  refuseLargeDocument(bytes.length);
  if (extension === ".pdf") {
    try {
      return await pdfText(bytes, signal);
    } catch (error) {
      if (!(error instanceof PdfTextError)) throw error;
      if (error.message === SCANNED) throw new DocumentTextError(error.message, true);
      if (/password|cancelled|too much text|500 pages|25 MB/.test(error.message)) throw new DocumentTextError(error.message);
      const text = await pdftotext(bytes);
      if (text) return text;
      throw new DocumentTextError(error.message);
    }
  }
  return officeText(bytes, extension, signal);
}

/** The first pages of a scanned PDF as PNGs in `folder` (made once, kept), or [] when poppler is not installed. */
export async function pdfPagePictures(path: string, folder: string, maxPages: number): Promise<string[]> {
  const pages = async () => (await readdir(folder).catch(() => [] as string[])).filter((name) => /^page-\d+\.png$/.test(name)).sort().map((name) => join(folder, name));
  const kept = await pages();
  if (kept.length) return kept.slice(0, maxPages);
  const tool = poppler("pdftoppm");
  if (!tool) return [];
  const partial = `${folder}.${process.pid}.partial`;
  await rm(partial, { recursive: true, force: true });
  await mkdir(partial, { recursive: true, mode: 0o700 });
  try {
    await run(tool, ["-png", "-r", "110", "-f", "1", "-l", String(maxPages), path, join(partial, "page")], { timeout: 30_000 });
    await rm(folder, { recursive: true, force: true });
    await rename(partial, folder);
  } catch {
    await rm(partial, { recursive: true, force: true });
    return [];
  }
  // pdftoppm pads page numbers to the document's page count, so names sort as numbers
  return (await pages()).slice(0, maxPages);
}
