import { lazy, Suspense, useEffect, useEffectEvent, useState, type KeyboardEvent } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { selectName } from "@/lib/rename";
import { ApiError } from "@/state/api";
import { useDocument, useDocumentSaves } from "@/state/server-data/bot-documents";
import type { Bot } from "@/state/store";
import { Download, History, MoreHorizontal, Pencil, Trash2 } from "@/icons";
import { BareField, BareTextArea } from "@/components/atoms/BareField";
import { fieldBox } from "@/components/atoms/field-look";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { FileKindIcon } from "@/components/atoms/icons/FileKindIcon";
import { shortAge } from "@/lib/short-age";
import { htmlPreviewDocument } from "@/components/organisms/attachments/HtmlFilePreview";
import { Menu, menuGroups, MenuTrigger } from "@/components/molecules/Menu";
import { parseSheet, sheetCsv } from "../../../../../../packages/shared/documents";
import { documentShapeLine, downloadDocument, glyphName, type DocumentWithContent } from "./document-data";
import { documentEdits, type Draft } from "./document-edits";
import { SheetGrid } from "./SheetGrid";
import { NotRefreshed } from "@/components/molecules/LoadFailed";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import { PageNotLoaded } from "@/components/molecules/LoadFailed";
import { loadWhenServed } from "@/lib/stale-chunks";

const ChatMarkdown = lazy(() => loadWhenServed(() => import("@/components/organisms/chat/ChatMarkdown")).then((module) => ({ default: module.ChatMarkdown })));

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
      <BareTextArea
        grows={false}
        data-document-editor={doc.kind}
        aria-label={t("documents.editor", { title: doc.title })}
        value={draft.text}
        spellCheck={doc.kind === "markdown"}
        onValueChange={(text) => onDraft({ text })}
        onKeyDown={keepEscape}
        className="min-h-[calc(100dvh-220px)] flex-1 rounded-xl bg-(--chat-card) px-4 py-3 font-mono text-label leading-[1.65]"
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
        className="min-h-[calc(100dvh-200px)] w-full flex-1 rounded-xl bg-white"
      />
    );
  }
  return (
    <article data-selectable="" data-document-view="markdown" className="mx-auto w-full max-w-[72ch] px-1 pb-6 text-lead leading-[1.65] text-ink">
      <Suspense fallback={<Loading />}><ChatMarkdown text={doc.content} /></Suspense>
    </article>
  );
}

function Loading() {
  return (
    <div role="status" aria-label={t("documents.loading")}>
      <div className="h-48 animate-pulse rounded-xl bg-ink/[0.04]" />
    </div>
  );
}

const headCls = "flex min-w-0 items-start gap-3 px-1";
const iconCls = "mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-ink/[0.05]";
const titleCls = "text-pretty break-words text-title font-semibold leading-6 text-ink";

function WaitingDocument({ name, titleIsAbove }: Pick<OpenedDocument, "name" | "titleIsAbove">) {
  return (
    <div aria-busy="true" className="flex min-w-0 flex-1 flex-col gap-3">
      <header className={cn(headCls, titleIsAbove && "items-center")}>
        <span className={iconCls} />
        <div className="min-w-0 flex-1">
          {!titleIsAbove && <h2 dir="auto" className={cn(titleCls, "min-h-6")}>{name}</h2>}
          <p className="mt-0.5 h-[18px]" />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button disabled icon={<Pencil />}>{t("documents.edit")}</Button>
          <IconButton look="filled" disabled label={t("documents.menu", { title: name ?? "" })}><MoreHorizontal size={16} /></IconButton>
        </div>
      </header>
      <Loading />
    </div>
  );
}

interface OpenedDocument { bot: Bot; id: string; name?: string; keepEditsFor?: string; titleIsAbove?: boolean; onTitle?: (title: string) => void }

export function DocumentPage({ id, ...opened }: Omit<OpenedDocument, "id"> & { id: string | null }) {
  return id ? <OpenDocument id={id} {...opened} /> : <EmptyNote role="alert" className="py-10">{t("documents.none")}</EmptyNote>;
}

function OpenDocument({ bot, id, name: knownName, keepEditsFor, titleIsAbove, onTitle }: OpenedDocument) {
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
  const say = useEffectEvent((read: string) => onTitle?.(read));
  useEffect(() => { if (title) say(title); }, [title]);

  const dirty = edit !== null && draftText(edit.draft) !== draftText(draftOf(edit.doc));
  useEffect(() => {
    if (!keepEditsFor) return;
    if (edit) documentEdits.set(keepEditsFor, { ...edit, isDirty: dirty });
    else documentEdits.delete(keepEditsFor);
  }, [keepEditsFor, edit, dirty]);

  if (deleted) return <EmptyNote role="alert" className="py-10">{t("documents.deleted")}</EmptyNote>;
  if (isGone && !edit) return <EmptyNote role="alert" className="py-10">{t("documents.gone")}</EmptyNote>;
  if (!doc) return failed ? <PageNotLoaded className="py-10" askAgain={askAgain}>{t("documents.error.load")}</PageNotLoaded> : <WaitingDocument name={knownName} titleIsAbove={titleIsAbove} />;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    await work().catch((reason: unknown) => {
      const stale = reason instanceof ApiError && reason.status === 409;
      setError({ text: stale ? t("documents.error.stale", { name: bot.name }) : friendlyError(reason, t("documents.error.save")), stale });
    });
    setBusy(false);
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
  const offline = bot.deviceOffline;
  const menu = menuGroups([
    [
      offline ? null : { key: "rename", label: t("documents.rename"), icon: <Pencil size={16} />, onSelect: () => { setName(doc.title); setMode("rename"); } },
      { key: "download", label: t("documents.download"), icon: <Download size={16} />, onSelect: () => void downloadDocument(doc).catch((reason) => setError({ text: friendlyError(reason, t("documents.error.load")) })) },
      offline || !doc.versions.length ? null : { key: "restore", label: t("documents.restore"), icon: <History size={16} />, onSelect: () => void restore() },
    ],
    [offline ? null : { key: "delete", label: t("common.delete"), icon: <Trash2 size={16} />, danger: true, onSelect: () => setMode("delete") }],
  ]);

  return (
    <div data-document-page={doc.kind} className="flex min-w-0 flex-1 flex-col gap-3">
      <header className={cn(headCls, titleIsAbove && "items-center")}>
        <span className={iconCls}><FileKindIcon name={glyphName(doc.kind)} /></span>
        <div className="min-w-0 flex-1">
          {mode === "rename" ? (
            <BareField
              autoFocus
              aria-label={t("documents.rename.label")}
              value={name}
              maxLength={120}
              onFocus={(event) => selectName(event.currentTarget)}
              onValueChange={setName}
              onKeyDown={(event) => {
                if (event.key === "Enter") void rename();
                if (event.key === "Escape") { event.preventDefault(); setMode("view"); }
              }}
              onBlur={() => { if (!busy) void rename(); }}
              className={cn(fieldBox({}), "h-8 px-2 text-title font-semibold leading-6 phone-typing:text-title")}
            />
          ) : !titleIsAbove && (
            <h2 data-selectable="" dir="auto" className={titleCls}>{doc.title}</h2>
          )}
          <div className="mt-0.5 flex min-w-0 items-center gap-2">
            <p className="min-w-0 truncate text-small leading-4.5 text-ink-tertiary">
              {documentShapeLine(doc)} · {author} · {shortAge(doc.updatedAt, Date.now())}
            </p>
            {!editing && <NotRefreshed of={{ failed, askAgain }} />}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {editing ? (
            <>
              <Button look="quiet" disabled={busy} onClick={leaveEdit}>{t("common.cancel")}</Button>
              <Button look="primary" data-document-save="" busy={busy} disabled={!dirty || offline} onClick={() => void save()}>{t("common.save")}</Button>
            </>
          ) : (
            <>
              <Button data-document-edit="" icon={<Pencil />} disabled={offline} onClick={() => setEdit({ doc, draft: draftOf(doc) })}>{t("documents.edit")}</Button>
              <Menu label={t("documents.menu", { title: doc.title })} rows={menu}>
                <MenuTrigger render={<IconButton look="filled" label={t("documents.menu", { title: doc.title })}><MoreHorizontal size={16} /></IconButton>} />
              </Menu>
            </>
          )}
        </div>
      </header>

      {mode === "delete" && (
        <div role="group" aria-label={t("documents.delete.ask", { title: doc.title })} className="flex flex-wrap items-center gap-2 rounded-menu bg-ink/[0.04] px-3 py-2">
          <p className="min-w-0 flex-1 text-label text-ink">{t("documents.delete.ask", { title: doc.title })}</p>
          <Button look="quiet" disabled={busy} onClick={() => setMode("view")}>{t("common.cancel")}</Button>
          <Button look="danger" busy={busy} onClick={() => void remove()}>{t("common.delete")}</Button>
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center gap-2 rounded-menu bg-danger-wash px-3 py-2">
          <p role="alert" className="min-w-0 flex-1 text-label text-ink">{error.text}</p>
          {error.stale && <Button onClick={() => { leaveEdit(); void askAgain(); }}>{t("documents.reload")}</Button>}
        </div>
      )}

      <Body doc={doc} draft={draft} onDraft={(next) => setEdit({ doc, draft: next })} />
    </div>
  );
}
