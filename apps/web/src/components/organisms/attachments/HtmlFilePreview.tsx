import { lazy, Suspense, useEffect, useState } from "react";
import { Check, Code2, Download, ExternalLink, Eye, RotateCcw } from "@/icons";
import { requestMessageFile, type MessageAttachmentContext } from "./message-file";
import { previewErrorOf, PreviewLoading, PreviewTrouble, type PreviewError } from "./PreviewState";
import { useLocalFileSave } from "./use-file-save";
import { IconButton, type IconButtonSize } from "@/components/atoms/IconButton";
import { TableDialog } from "@/components/molecules/RichTable";
import { PdfFileContent } from "./PdfFilePreview";
import { readTableResponse, TableFileContent } from "./TableFilePreview";
import { tableDelimiter } from "@/lib/table-data";
import { filePreviewKind } from "@/lib/file-preview-kind";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useOptionalStoreRef } from "@/state/store-ref";
import { Problem } from "@/components/molecules/Problem";
import { loadWhenServed } from "@/lib/stale-chunks";

export const HTML_PREVIEW_MAX_BYTES = 2 * 1024 * 1024;

/** Security: the frame may draw what the file carries inline, and fetch nothing at all. */
export const HTML_PREVIEW_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; media-src data:";

const ChatMarkdown = lazy(() => loadWhenServed(() => import("@/components/organisms/chat/ChatMarkdown")).then((module) => ({ default: module.ChatMarkdown })));

function aimLinksAtPopups(page: ParentNode) {
  for (const link of page.querySelectorAll("a, area")) link.setAttribute("target", "_blank");
  for (const template of page.querySelectorAll("template")) aimLinksAtPopups(template.content);
}

function withLinksAtPopups(source: string): string {
  if (!/target|<svg/i.test(source)) return source;
  const page = new DOMParser().parseFromString(source, "text/html");
  aimLinksAtPopups(page);
  return page.documentElement.outerHTML;
}

/** Security: every link asks for a popup, which the empty sandbox blocks. A link drawn in an SVG ignores `<base target>`. */
export function htmlPreviewDocument(source: string): string {
  return `<meta http-equiv="Content-Security-Policy" content="${HTML_PREVIEW_CSP}"><base target="_blank">${withLinksAtPopups(source)}`;
}

export function htmlBrowserBridge(): ((source: string, name: string) => Promise<unknown>) | undefined {
  return typeof window === "undefined" ? undefined : window.takoDesktop?.openHtmlInBrowser;
}

export function useFilePreview(path: string, name: string, message?: MessageAttachmentContext) {
  const store = useOptionalStoreRef();
  const [open, setOpen] = useState(false);
  const kind = message === undefined ? null : previewKind(path, name);
  return {
    opens: kind !== null,
    label: t(kind === "html" ? "html.preview" : kind === "table" ? "table.preview" : "filePreview.open", { name }),
    show: () => {
      if (message && store?.state().rightSide) return store.dispatch({ type: "openTab", tab: { kind: "file", ...message, path, name } });
      setOpen(true);
    },
    dialog: kind && open && message
      ? <TableDialog title={name} onClose={() => setOpen(false)}>
        <FilePreviewContent key={`${message.threadId}:${message.messageId}:${path}`} path={path} name={name} message={message} />
      </TableDialog>
      : null,
  };
}

const previewKind = (path: string, name: string) => filePreviewKind(name) ?? filePreviewKind(path);

export function FilePreviewContent({ path, name, message }: { path: string; name: string; message: MessageAttachmentContext }) {
  switch (previewKind(path, name)) {
    case "html": return <HtmlFileContent path={path} name={name} message={message} />;
    case "pdf": return <PdfFileContent path={path} name={name} message={message} />;
    case "table": return <TableFileContent path={path} name={name} message={message} delimiter={tableDelimiter(name) ?? tableDelimiter(path) ?? ","} />;
    case "markdown": return <TextFileContent path={path} name={name} message={message} markdown />;
    default: return <TextFileContent path={path} name={name} message={message} markdown={false} />;
  }
}

export function chipNameAction(preview: ReturnType<typeof useFilePreview>, save: ReturnType<typeof useLocalFileSave>, name: string) {
  if (preview.opens) return { onClick: preview.show, disabled: false, "aria-label": preview.label };
  return { onClick: () => void save.save(), disabled: save.state === "saving", "aria-label": save.retryable ? t("attach.retrySaveAria", { name }) : t("attach.saveAria", { name }) };
}

export function SaveIconButton({ name, save, size, className }: { name: string; save: ReturnType<typeof useLocalFileSave>; size?: IconButtonSize; className?: string }) {
  return (
    <IconButton size={size} className={className} label={save.retryable ? t("attach.retrySaveAria", { name }) : t("attach.saveAria", { name })} busy={save.state === "saving"} onClick={() => void save.save()}>
      {save.state === "saved" ? <Check size={14} className="text-success" />
        : save.retryable ? <RotateCcw size={14} className="text-danger" />
          : <Download size={14} />}
    </IconButton>
  );
}

export function OpenInBrowserButton({ source, name, onError }: { source: string; name: string; onError: (reason: string) => void }) {
  const open = htmlBrowserBridge();
  if (!open) return null;
  return <IconButton label={t("html.openInBrowser", { name })} onClick={() => {
    onError("");
    open(source, name).catch((reason: unknown) => onError(friendlyError(reason, t("html.openFailed"))));
  }}><ExternalLink size={14} /></IconButton>;
}

function useFileText(path: string, message: MessageAttachmentContext) {
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<string | null>(null);
  const [error, setError] = useState<PreviewError | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    setSource(null);
    void (async () => {
      try {
        const response = await requestMessageFile(path, message, controller.signal);
        const text = await readTableResponse(response, controller.signal, HTML_PREVIEW_MAX_BYTES);
        if (!controller.signal.aborted) setSource(text);
      } catch (reason) {
        if (!controller.signal.aborted) setError(previewErrorOf(reason));
      }
    })();
    return () => controller.abort();
  }, [path, message.threadId, message.messageId, attempt]);
  return { source, error, reload: () => setAttempt(attempt + 1) };
}

const PAGE_LINES = { gone: "attach.gone", size: "html.tooLarge", load: "html.loadFailed" } as const;
const TEXT_LINES = { gone: "attach.gone", size: "filePreview.tooLarge", load: "filePreview.loadFailed" } as const;

const SOURCE_CLASS = "max-h-[72dvh] in-data-[file-tab]:max-h-none overflow-auto rounded-lg border border-transparent bg-inset p-3 text-small leading-5 whitespace-pre-wrap break-words text-ink";

function HtmlFileContent({ path, name, message }: { path: string; name: string; message: MessageAttachmentContext }) {
  const { source, error, reload } = useFileText(path, message);
  const [showSource, setShowSource] = useState(false);
  const [openFailed, setOpenFailed] = useState("");
  const save = useLocalFileSave(path, name, message);
  if (error) return <PreviewTrouble error={error} line={t(PAGE_LINES[error])} onRetry={reload} path={path} name={name} message={message} />;
  if (source === null) return <PreviewLoading line={t("html.loading")} />;
  return <div className="flex flex-col gap-2">
    <div className="flex items-center justify-end gap-1">
      <IconButton pressed={showSource} label={t(showSource ? "html.rendered" : "html.source")} onClick={() => setShowSource(!showSource)}>{showSource ? <Eye size={14} /> : <Code2 size={14} />}</IconButton>
      <IconButton label={t("html.reload")} onClick={reload}><RotateCcw size={14} /></IconButton>
      <OpenInBrowserButton source={source} name={name} onError={setOpenFailed} />
      <IconButton label={t("attach.saveAria", { name })} busy={save.state === "saving"} onClick={() => void save.save()}><Download size={14} /></IconButton>
    </div>
    <Problem at="inline" className="text-end">{save.state === "failed" && save.reason}</Problem>
    <Problem at="inline" className="text-end">{openFailed}</Problem>
    {showSource
      ? <pre data-selectable="" className={SOURCE_CLASS}>{source}</pre>
      : <HtmlPreviewFrame source={source} name={name} />}
  </div>;
}

export function TextFileContent({ path, name, message, markdown }: { path: string; name: string; message: MessageAttachmentContext; markdown: boolean }) {
  const { source, error, reload } = useFileText(path, message);
  const [showSource, setShowSource] = useState(false);
  const save = useLocalFileSave(path, name, message);
  if (error) return <PreviewTrouble error={error} line={t(TEXT_LINES[error])} onRetry={reload} path={path} name={name} message={message} />;
  if (source === null) return <PreviewLoading line={t("filePreview.loading")} />;
  const formatted = markdown && !showSource;
  return <div className="flex flex-col gap-2">
    <div className="flex items-center justify-end gap-1">
      {markdown && <IconButton pressed={showSource} label={t(showSource ? "filePreview.formatted" : "html.source")} onClick={() => setShowSource(!showSource)}>{showSource ? <Eye size={14} /> : <Code2 size={14} />}</IconButton>}
      <SaveIconButton name={name} save={save} />
    </div>
    <Problem at="inline" className="text-end">{save.state === "failed" && save.reason}</Problem>
    {formatted
      ? <div data-file-preview="markdown" data-selectable="" className="max-h-[72dvh] in-data-[file-tab]:max-h-none overflow-auto rounded-lg bg-inset px-4 py-3 text-lead leading-6 text-ink">
        <Suspense fallback={<PreviewLoading line={t("filePreview.loading")} />}><ChatMarkdown text={source} /></Suspense>
      </div>
      : <pre data-file-preview="text" data-selectable="" className={`${SOURCE_CLASS} font-mono`}>{source}</pre>}
  </div>;
}

export function HtmlPreviewFrame({ source, name }: { source: string; name: string }) {
  return <iframe sandbox="" referrerPolicy="no-referrer" srcDoc={htmlPreviewDocument(source)} title={t("html.frameTitle", { name })} className="h-[72dvh] in-data-[file-tab]:h-[calc(100dvh-7.5rem)] w-full rounded-lg border border-transparent bg-white" />;
}
