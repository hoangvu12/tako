import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { requestMessageFile, type MessageAttachmentContext } from "./message-file";
import { previewErrorOf, PreviewLoading, PreviewTrouble, type PreviewError } from "./PreviewState";
import { t } from "@/lib/i18n";
import { loadWhenServed } from "@/lib/stale-chunks";

export const PDF_PREVIEW_MAX_BYTES = 30 * 1024 * 1024;
const FIRST_PAGES = 2;
const LINES = { gone: "attach.gone", size: "pdf.tooLarge", load: "pdf.loadFailed" } as const;

interface OpenedPdf { loaded: Promise<PDFDocumentProxy>; close: () => void }

async function openPdf(data: ArrayBuffer): Promise<OpenedPdf> {
  const [pdfjs, { default: PdfWorker }] = await loadWhenServed(() => Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?worker")]));
  // Capacitor 8 types each file by its extension, so the worker must be a bundled .js file.
  const port = new PdfWorker(), worker = pdfjs.PDFWorker.create({ port });
  const loading = pdfjs.getDocument({ data, worker });
  const close = () => void loading.destroy().catch(() => {}).then(() => { worker.destroy(); port.terminate(); });
  return { loaded: loading.promise, close };
}

function PdfPageCanvas({ doc, number, width, eager }: { doc: PDFDocumentProxy; number: number; width: number; eager: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(eager);
  const [ratio, setRatio] = useState(1.294);
  useEffect(() => {
    const el = canvas.current;
    if (near || !el) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) { setNear(true); observer.disconnect(); } }, { rootMargin: "600px 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near || !width) return;
    let task: { cancel(): void } | null = null;
    let alive = true;
    void doc.getPage(number).then((page) => {
      const el = canvas.current;
      if (!alive || !el) return;
      const base = page.getViewport({ scale: 1 });
      const scale = (width / base.width) * Math.min(window.devicePixelRatio || 1, 3);
      const viewport = page.getViewport({ scale });
      el.width = Math.floor(viewport.width);
      el.height = Math.floor(viewport.height);
      setRatio(base.height / base.width);
      const run = page.render({ canvas: el, viewport });
      task = run;
      return run.promise;
    }).catch(() => {});
    return () => { alive = false; task?.cancel(); };
  }, [doc, number, width, near]);
  return <canvas ref={canvas} aria-label={t("pdf.page", { number, count: doc.numPages })} role="img"
    className="block w-full rounded-square bg-white shadow-[0_1px_4px_rgb(0_0_0/0.12)]" style={{ aspectRatio: String(1 / ratio) }} />;
}

export function PdfFileContent({ path, name, message }: { path: string; name: string; message: MessageAttachmentContext }) {
  const box = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<PreviewError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let pdf: OpenedPdf | null = null;
    setError(null);
    setDoc(null);
    void (async () => {
      try {
        const response = await requestMessageFile(path, message, controller.signal);
        if (Number(response.headers.get("content-length")) > PDF_PREVIEW_MAX_BYTES) { await response.body?.cancel(); throw new Error("size"); }
        const data = await response.arrayBuffer();
        if (data.byteLength > PDF_PREVIEW_MAX_BYTES) throw new Error("size");
        pdf = await openPdf(data);
        if (controller.signal.aborted) return pdf.close();
        const opened = await pdf.loaded;
        if (!controller.signal.aborted) setDoc(opened);
      } catch (reason) {
        if (!controller.signal.aborted) setError(previewErrorOf(reason));
      }
    })();
    return () => { controller.abort(); pdf?.close(); };
  }, [path, message.threadId, message.messageId, attempt]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} data-pdf-preview="" className="flex flex-col gap-3 pb-4">
      {error ? (
        <PreviewTrouble error={error} line={t(LINES[error])} onRetry={() => setAttempt(attempt + 1)} path={path} name={name} message={message} />
      ) : !doc ? (
        <PreviewLoading line={t("filePreview.loading")} />
      ) : (
        Array.from({ length: doc.numPages }, (_, index) => <PdfPageCanvas key={index} doc={doc} number={index + 1} width={width} eager={index < FIRST_PAGES} />)
      )}
    </div>
  );
}
