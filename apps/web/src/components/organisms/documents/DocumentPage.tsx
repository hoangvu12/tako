import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { ApiError } from "@/state/api";
import { useDocument, useDocumentSaves } from "@/state/server-data/bot-documents";
import type { Bot } from "@/state/store";
import { Download, History, MoreHorizontal, Pencil, Trash2 } from "@/icons";
import { FileKindIcon } from "@/components/atoms/icons/FileKindIcon";
import { shortAge } from "@/components/organisms/bot-panel/LibraryTab";
import { LabelAction } from "@/components/molecules/rows";
import { htmlPreviewDocument } from "@/components/organisms/attachments/HtmlFilePreview";
import { SidebarPopoverMenu } from "@/components/molecules/SidebarPopoverMenu";
import { parseSheet, sheetCsv } from "../../../../../../packages/shared/documents";
import { documentShapeLine, downloadDocument, glyphName, type DocumentWithContent } from "./document-data";
import { documentEdits, type Draft } from "./document-edits";
import { SheetGrid } from "./SheetGrid";

const ChatMarkdown = lazy(() => import("@/components/organisms/chat/ChatMarkdown").then((module) => ({ default: module.ChatMarkdown })));

const pill = "tako-press inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:h-11";
const quietPill = cn(pill, "bg-ink/[0.06] text-ink hover:bg-ink/[0.1]");
const primaryPill = cn(pill, "bg-ink text-app hover:bg-ink/90");

function draftOf(doc: DocumentWithContent): Draft {
  return doc.kind === "sheet" ? { grid: parseSheet(doc.content) } : { text: doc.content };
}

function draftText(draft: Draft): string {
  return "grid" in draft ? sheetCsv(draft.grid) : draft.text;
}

const keepEscape = (event: KeyboardEvent<HTMLElement>) => {
  if (event.key !== "Escape") return;
  event.preventDefault();
  (event.target as HTMLElement).blur?.();
};

function Body({ doc, draft, onDraft }: { doc: DocumentWithContent; draft: Draft | null; onDraft: (next: Draft) => void }) {
  if (doc.kind === "sheet") {
    const grid = draft && "grid" in draft ? draft.grid : parseSheet(doc.content);
    return <SheetGrid grid={grid} editing={draft !== null} title={doc.title} onChange={(next) => onDraft({ grid: next })} />;
  }
  if (draft && "text" in draft) {
    return (
      <textarea
        data-document-editor={doc.kind}
        aria-label={t("documents.editor", { title: doc.title })}
        value={draft.text}
        spellCheck={doc.kind === "markdown"}
        onChange={(event) => onDraft({ text: event.target.value })}
        onKeyDown={keepEscape}
        className="min-h-[calc(100dvh-220px)] w-full flex-1 resize-none rounded-[12px] bg-(--chat-card) px-4 py-3 font-mono text-[13px] leading-[1.65] text-ink outline-none focus-visible:ring-2 focus-visible:ring-focus"
      />
    );
  }
  if (doc.kind === "html") {
    return (
      <iframe
        data-document-frame=""
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={htmlPreviewDocument(doc.content)}
        title={t("html.frameTitle", { name: doc.title })}
        className="min-h-[calc(100dvh-200px)] w-full flex-1 rounded-[12px] bg-white"
      />
    );
  }
  return (
    <article data-selectable="" data-document-view="markdown" className="mx-auto w-full max-w-[72ch] px-1 pb-6 text-[15px] leading-[1.65] text-ink">
      <Suspense fallback={<Loading />}><ChatMarkdown text={doc.content} /></Suspense>
    </article>
  );
}

function Loading() {
  return (
    <div role="status" aria-label={t("documents.loading")}>
      <div className="h-48 animate-pulse rounded-[12px] bg-ink/[0.04]" />
    </div>
  );
}

const headCls = "flex min-w-0 items-start gap-3 px-1";
const iconCls = "mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-ink/[0.05]";
const titleCls = "text-pretty break-words text-[17px] font-semibold leading-6 text-ink";
const menuButtonCls = "flex size-8 cursor-pointer items-center justify-center rounded-full bg-ink/[0.06] text-ink hover:bg-ink/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:size-11";
const EditLabel = () => <><Pencil size={14} aria-hidden="true" />{t("documents.edit")}</>;

function WaitingDocument({ name }: { name?: string }) {
  return (
    <div aria-busy="true" className="flex min-w-0 flex-1 flex-col gap-3">
      <header className={headCls}>
        <span className={iconCls} />
        <div className="min-w-0 flex-1">
          <h2 dir="auto" className={cn(titleCls, "min-h-6")}>{name}</h2>
          <p className="mt-0.5 h-[18px]" />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" disabled className={quietPill}><EditLabel /></button>
          <button type="button" disabled aria-label={t("documents.menu", { title: name ?? t("documents.page") })} className={cn(menuButtonCls, "opacity-50")}><MoreHorizontal size={16} aria-hidden="true" /></button>
        </div>
      </header>
      <Loading />
    </div>
  );
}

function Trouble({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <p role="alert" className="text-pretty text-[13px] leading-[18px] text-ink-secondary">{children}</p>
      {action}
    </div>
  );
}

interface OpenedDocument { bot: Bot; id: string; name?: string; keepEditsFor?: string; onTitle?: (title: string) => void }

export function DocumentPage({ id, ...opened }: Omit<OpenedDocument, "id"> & { id: string | null }) {
  return id ? <OpenDocument id={id} {...opened} /> : <Trouble>{t("documents.none")}</Trouble>;
}

function OpenDocument({ bot, id, name: knownName, keepEditsFor, onTitle }: OpenedDocument) {
  const [deleted, setDeleted] = useState(false);
  const { value, failed, isGone, askAgain } = useDocument(bot.id, deleted ? null : id);
  const saves = useDocumentSaves(bot.id, id);
  const [edit, setEdit] = useState<{ doc: DocumentWithContent; draft: Draft } | null>(() => (keepEditsFor && documentEdits.get(keepEditsFor)) || null);
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; stale?: boolean } | null>(null);
  const doc = edit?.doc ?? value, draft = edit?.draft ?? null;

  const title = doc?.title;
  const said = useRef(onTitle);
  said.current = onTitle;
  useEffect(() => { if (title) said.current?.(title); }, [title]);

  const dirty = edit !== null && draftText(edit.draft) !== draftText(draftOf(edit.doc));
  useEffect(() => {
    if (!keepEditsFor) return;
    if (edit) documentEdits.set(keepEditsFor, { ...edit, isDirty: dirty });
    else documentEdits.delete(keepEditsFor);
  }, [keepEditsFor, edit, dirty]);

  if (deleted) return <Trouble>{t("documents.deleted")}</Trouble>;
  if (isGone && !edit) return <Trouble>{t("documents.gone")}</Trouble>;
  if (!doc) return failed ? <Trouble action={<button type="button" className={quietPill} onClick={() => void askAgain()}>{t("chat.retry")}</button>}>{t("documents.error.load")}</Trouble> : <WaitingDocument name={knownName} />;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await work(); }
    catch (reason) {
      const stale = reason instanceof ApiError && reason.status === 409;
      setError({ text: stale ? t("documents.error.stale", { name: bot.name }) : friendlyError(reason, t("documents.error.save")), stale });
    } finally { setBusy(false); }
  };
  const save = () => run(async () => {
    if (dirty) await saves.write(draftText(edit.draft), edit.doc.version);
    setEdit(null);
  });
  const rename = () => run(async () => {
    const title = name.trim();
    if (title && title !== doc.title) await saves.rename(title);
    setMode("view");
  });
  const restore = () => run(async () => {
    const previous = doc.versions[0];
    if (previous) await saves.restore(previous.version);
  });
  const remove = () => run(async () => {
    await saves.remove();
    setDeleted(true);
  });
  const leaveEdit = () => {
    setEdit(null);
    setError(null);
  };

  const editing = draft !== null;
  const author = doc.by === "person" ? t("documents.byYou") : t("documents.byBot", { name: bot.name });
  const menu = [
    { key: "rename", label: t("documents.rename"), icon: <Pencil size={14} aria-hidden="true" />, onSelect: () => { setName(doc.title); setMode("rename"); } },
    { key: "download", label: t("documents.download"), icon: <Download size={14} aria-hidden="true" />, onSelect: () => void downloadDocument(doc).catch((reason) => setError({ text: friendlyError(reason, t("documents.error.load")) })) },
    ...(doc.versions.length
      ? [{ key: "restore", label: t("documents.restore"), icon: <History size={14} aria-hidden="true" />, onSelect: () => void restore() }]
      : []),
    { key: "delete", label: t("common.delete"), icon: <Trash2 size={14} aria-hidden="true" />, separatorBefore: true, onSelect: () => setMode("delete") },
  ];

  return (
    <div data-document-page={doc.kind} className="flex min-w-0 flex-1 flex-col gap-3">
      <header className={headCls}>
        <span className={iconCls}><FileKindIcon name={glyphName(doc.kind)} /></span>
        <div className="min-w-0 flex-1">
          {mode === "rename" ? (
            <input
              autoFocus
              aria-label={t("documents.rename.label")}
              value={name}
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void rename();
                if (event.key === "Escape") { event.preventDefault(); setMode("view"); }
              }}
              onBlur={() => { if (!busy) void rename(); }}
              className="h-8 w-full rounded-lg bg-ink/[0.05] px-2 text-[17px] font-semibold leading-6 text-ink outline-none focus-visible:ring-2 focus-visible:ring-focus"
            />
          ) : (
            <h2 data-selectable="" dir="auto" className={titleCls}>{doc.title}</h2>
          )}
          <div className="mt-0.5 flex min-w-0 items-center gap-2">
            <p className="min-w-0 truncate text-[12px] leading-[18px] text-ink-tertiary">
              {documentShapeLine(doc)} · {author} · {shortAge(doc.updatedAt, Date.now())}
            </p>
            {failed && !editing && <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {editing ? (
            <>
              <button type="button" disabled={busy} onClick={leaveEdit} className={cn(pill, "text-ink-secondary hover:bg-ink/[0.06]")}>{t("common.cancel")}</button>
              <button type="button" data-document-save="" disabled={busy || !dirty || bot.deviceOffline} onClick={() => void save()} className={primaryPill}>{t("common.save")}</button>
            </>
          ) : (
            <>
              <button type="button" data-document-edit="" disabled={bot.deviceOffline} onClick={() => setEdit({ doc, draft: draftOf(doc) })} className={quietPill}>
                <EditLabel />
              </button>
              <SidebarPopoverMenu
                grok
                placement="below"
                align="end"
                ariaLabel={t("documents.menu", { title: doc.title })}
                triggerClassName={menuButtonCls}
                renderTrigger={() => <MoreHorizontal size={16} aria-hidden="true" />}
                items={bot.deviceOffline ? menu.filter(({ key }) => key === "download") : menu}
              />
            </>
          )}
        </div>
      </header>

      {mode === "delete" && (
        <div role="group" aria-label={t("documents.delete.ask", { title: doc.title })} className="flex flex-wrap items-center gap-2 rounded-[12px] bg-ink/[0.04] px-3 py-2">
          <p className="min-w-0 flex-1 text-[13px] leading-[18px] text-ink">{t("documents.delete.ask", { title: doc.title })}</p>
          <button type="button" disabled={busy} onClick={() => setMode("view")} className={cn(pill, "text-ink-secondary hover:bg-ink/[0.06]")}>{t("common.cancel")}</button>
          <button type="button" disabled={busy} onClick={() => void remove()} className={cn(pill, "bg-danger text-white hover:brightness-110")}>{t("common.delete")}</button>
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center gap-2 rounded-[12px] bg-danger/[0.08] px-3 py-2">
          <p role="alert" className="min-w-0 flex-1 text-[13px] leading-[18px] text-ink">{error.text}</p>
          {error.stale && <button type="button" className={quietPill} onClick={() => { leaveEdit(); void askAgain(); }}>{t("documents.reload")}</button>}
        </div>
      )}

      <Body doc={doc} draft={draft} onDraft={(next) => setEdit({ doc, draft: next })} />
    </div>
  );
}
