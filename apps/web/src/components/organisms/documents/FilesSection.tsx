import { useState } from "react";

import { cn } from "@/lib/cn";
import { Pressable } from "@/components/atoms/Pressable";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useBotDocuments, useDocumentListSaves, useDocumentToSave, type DocumentListSaves } from "@/state/server-data/bot-documents";
import { useStore, type Bot } from "@/state/store";
import { Download, Pencil, Trash2 } from "@/icons";
import { TextField } from "@/components/atoms/TextField";
import { Button } from "@/components/atoms/Button";
import { Card, LabelAction } from "@/components/molecules/RowGroup";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import { FileKindIcon } from "@/components/atoms/icons/FileKindIcon";
import { shortAge } from "@/components/organisms/bot-panel/LibraryTab";
import type { SimplePageId } from "@/components/organisms/bot-panel/page-registry";
import { Menu, MenuContextTrigger } from "@/components/molecules/Menu";
import {
  documentShapeLine, documentsShownIn, downloadDocument, glyphName, setOpenDocument, type DocumentMeta,
} from "./document-data";
import { LoadFailed, NotRefreshed } from "@/components/molecules/LoadFailed";
import { smallRowsCls } from "@/components/molecules/Row";

const PREVIEW = 3;

const rowCls = "group relative flex min-h-[max(44px,var(--row-min,44px)-8px)] w-full min-w-0 items-center gap-2 rounded-field px-2 py-1.5 text-start text-label tracking-[0.015em] text-ink";

const WaitingFile = () => <div className={smallRowsCls}><div aria-busy="true" className={rowCls} /></div>;

function FileRow({ bot, doc, now, saves, onOpen }: {
  bot: Bot;
  doc: DocumentMeta;
  now: number;
  saves: DocumentListSaves;
  onOpen: (doc: DocumentMeta) => void;
}) {
  const [mode, setMode] = useState<"idle" | "rename" | "delete">("idle");
  const [name, setName] = useState(doc.title);
  const [notDownloaded, setNotDownloaded] = useState("");
  const readWhole = useDocumentToSave(bot.id);
  const busy = saves.busy(doc.id);
  const error = notDownloaded || saves.failed(doc.id);
  const rename = async () => {
    const title = name.trim();
    setNotDownloaded("");
    if (!title || title === doc.title || await saves.rename(doc.id, title)) setMode("idle");
  };
  const remove = () => {
    setNotDownloaded("");
    void saves.remove(doc.id);
  };
  const download = async () => {
    setNotDownloaded("");
    try { await downloadDocument(await readWhole(doc.id)); }
    catch (reason) { setNotDownloaded(friendlyError(reason, t("documents.error.save"))); }
  };

  if (mode === "rename") {
    return (
      <div data-files-row="rename" className={cn(rowCls, "flex-wrap")}>
        <span className="flex size-6 shrink-0 items-center justify-center"><FileKindIcon name={glyphName(doc.kind)} /></span>
        <TextField
          autoFocus
          size="row"
          aria-label={t("documents.rename.label")}
          value={name}
          maxLength={120}
          onValueChange={setName}
          onEnter={() => void rename()}
          onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); setMode("idle"); setName(doc.title); } }}
          className="flex-1"
        />
        <Button look="quiet" size="row" disabled={busy} onClick={() => { setMode("idle"); setName(doc.title); }}>{t("common.cancel")}</Button>
        <Button look="primary" size="row" busy={busy} disabled={!name.trim()} onClick={() => void rename()}>{t("common.save")}</Button>
        {error && <p role="alert" className="w-full px-8 text-[12px] text-danger">{error}</p>}
      </div>
    );
  }

  if (mode === "delete") {
    return (
      <div data-files-row="delete" role="group" aria-label={t("documents.delete.ask", { title: doc.title })} className={cn(rowCls, "flex-wrap bg-ink/[0.035]")}>
        <span className="min-w-0 flex-1 text-pretty">{t("documents.delete.ask", { title: doc.title })}</span>
        <Button look="quiet" size="row" disabled={busy} onClick={() => setMode("idle")}>{t("common.cancel")}</Button>
        <Button look="danger" size="row" busy={busy} onClick={remove}>{t("common.delete")}</Button>
        {error && <p role="alert" className="w-full text-[12px] text-danger">{error}</p>}
      </div>
    );
  }

  return (
    <div data-files-row={doc.id} className={cn("relative min-w-0", smallRowsCls)}>
      <Menu
        label={t("documents.menu", { title: doc.title })}
        align="start"
        rows={[
          { key: "rename", label: t("documents.rename"), icon: <Pencil size={16} />, onSelect: () => setMode("rename") },
          { key: "download", label: t("documents.download"), icon: <Download size={16} />, onSelect: () => void download() },
          { key: "delete", label: t("common.delete"), icon: <Trash2 size={16} />, startsGroup: true, danger: true, onSelect: () => setMode("delete") },
        ]}
      >
        <MenuContextTrigger
          render={<Pressable aria-haspopup="menu" />}
          onClick={() => onOpen(doc)}
          className={cn(rowCls, "hover:bg-ink/[0.06] data-open:bg-ink/[0.06]")}
        >
          <span className="flex size-6 shrink-0 items-center justify-center"><FileKindIcon name={glyphName(doc.kind)} /></span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span dir="auto" data-tip-clipped={doc.title} className="truncate">{doc.title}</span>
            <span className="truncate text-[12px] leading-4 text-ink-tertiary">{documentShapeLine(doc)} · {shortAge(doc.updatedAt, now)}</span>
          </span>
        </MenuContextTrigger>
      </Menu>
      {error && <p role="alert" className="px-10 pb-1 text-[12px] text-danger">{error}</p>}
    </div>
  );
}

export function useFiles(bot: Bot, onOpenPage: (page: SimplePageId) => void) {
  const { value: documents, failed, askAgain } = useBotDocuments(bot.id);
  const saves = useDocumentListSaves(bot.id);
  const { state, dispatch } = useStore();
  const open = (doc: DocumentMeta) => {
    if (state.rightSide) return dispatch({ type: "openTab", tab: { kind: "document", botId: bot.id, documentId: doc.id, name: doc.title } });
    setOpenDocument({ botId: bot.id, id: doc.id });
    onOpenPage("document");
  };
  return { documents, failed, askAgain, saves, open, expected: documents ? 0 : Math.min(documentsShownIn(bot), PREVIEW) };
}

export function FilesSection({ bot, files, onOpen }: { bot: Bot; files: ReturnType<typeof useFiles>; onOpen: (page: SimplePageId) => void }) {
  const { documents, failed, askAgain, saves, open, expected } = files;
  if (!documents?.length && !expected) return null;
  const now = Date.now();
  return (
    <Card
      label={t("documents.files")}
      anchor="files"
      action={documents && (failed || documents.length > PREVIEW) && (
        <span className="flex shrink-0 items-center gap-3">
          <NotRefreshed of={{ failed, askAgain }} />
          {documents.length > PREVIEW && <LabelAction data-panel-page="files" onClick={() => onOpen("files")}>{t("botPanel.library.viewAll")}</LabelAction>}
        </span>
      )}
    >
      {!documents && failed ? <LoadFailed askAgain={askAgain}>{t("documents.error.list")}</LoadFailed> : Array.from({ length: expected }, (_, at) => <WaitingFile key={at} />)}
      {documents?.slice(0, PREVIEW).map((doc) => <FileRow key={doc.id} bot={bot} doc={doc} now={now} saves={saves} onOpen={open} />)}
    </Card>
  );
}

export function FilesPage({ bot, onOpen }: { bot: Bot; onOpen: (page: SimplePageId) => void }) {
  const { documents, failed, askAgain, saves, open } = useFiles(bot, onOpen);
  const now = Date.now();
  if (failed && !documents) {
    return (
      <Card>
        <LoadFailed askAgain={askAgain}>{t("documents.error.list")}</LoadFailed>
      </Card>
    );
  }
  if (documents === null) return <div role="status" aria-label={t("documents.loading")} className="h-32 animate-pulse rounded-[12px] bg-ink/[0.04]" />;
  if (!documents.length) return <EmptyNote data-panel-empty="files">{t("documents.empty", { name: bot.name })}</EmptyNote>;
  return (
    <>
      {failed && <div className="flex justify-end px-3 pb-1"><NotRefreshed of={{ failed, askAgain }} /></div>}
      <Card>
        {documents.map((doc) => <FileRow key={doc.id} bot={bot} doc={doc} now={now} saves={saves} onOpen={open} />)}
      </Card>
    </>
  );
}
