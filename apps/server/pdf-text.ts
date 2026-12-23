import { documentWorkerReply, DocumentWorkerError } from "./document-worker.ts";
import { PDF_TEXT_LIMITS, type PdfTextReply } from "./pdf-text-contract.ts";

export class PdfTextError extends Error {}
const ERRORS = {
  corrupt: "That PDF could not be read. Try a valid, unlocked copy or page images.",
  password: "The PDF is password protected. Save an unlocked copy first.",
  empty: "The PDF has no readable text. Pass page images for a scanned document.",
  large: "The PDF has too much text for one extraction. Split it into smaller PDFs.",
  pages: "The PDF has more than 500 pages. Split it into smaller PDFs.",
} as const;
const STOPPED = {
  cancelled: "PDF extraction was cancelled.",
  slow: "Reading the PDF took too long. Split it into smaller PDFs.",
  crashed: "Reading the PDF exceeded its memory limit or could not finish. Split it into smaller PDFs.",
  ended: ERRORS.corrupt,
} as const;
let active = 0;

export async function pdfText(bytes: Buffer, signal?: AbortSignal): Promise<string> {
  if (bytes.length > PDF_TEXT_LIMITS.fileBytes) throw new PdfTextError("The PDF is over 25 MB. Split it into smaller PDFs.");
  if (!bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) throw new PdfTextError(ERRORS.corrupt);
  if (signal?.aborted) throw new PdfTextError(STOPPED.cancelled);
  if (active >= 2) throw new PdfTextError("PDF extraction is busy. Try again shortly.");
  active++;
  try {
    const data = Uint8Array.from(bytes);
    const reply = await documentWorkerReply<Exclude<PdfTextReply, { ready: true }>>("pdf-text", {
      workerData: data, transferList: [data.buffer], heapMb: 128, readMs: PDF_TEXT_LIMITS.timeoutMs, signal,
    });
    if ("error" in reply) throw new PdfTextError(ERRORS[reply.error]);
    if (Buffer.byteLength(reply.text) > PDF_TEXT_LIMITS.textBytes) throw new PdfTextError(ERRORS.large);
    return reply.text;
  } catch (error) {
    throw error instanceof DocumentWorkerError ? new PdfTextError(STOPPED[error.why]) : error;
  } finally {
    active--;
  }
}
