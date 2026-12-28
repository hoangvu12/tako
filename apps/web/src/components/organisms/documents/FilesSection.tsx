import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useBotDocuments, useDocumentListSaves, useDocumentToSave, type DocumentListSaves } from "@/state/server-data/bot-documents";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { useLongPress } from "@/mobile/ContextMenu";
import { useStore, type Bot } from "@/state/store";
import { Download, Pencil, Trash2 } from "@/icons";
import { Card, LabelAction, NoteRow, PanelEmpty } from "@/components/molecules/rows";
import { FileKindIcon } from "@/components/atoms/icons/FileKindIcon";
import { shortAge } from "@/components/organisms/bot-panel/LibraryTab";
import type { SimplePageId } from "@/components/organisms/bot-panel/page-registry";
import { MENU_SHEET } from "@/components/molecules/menu-recipe";
import { useMenuMotion } from "@/components/molecules/MenuMotion";
import { anchoredMenuPosition, MenuRows, menuOrigin, nextMenuIndex, type SidebarMenuItem } from "@/components/molecules/SidebarPopoverMenu";
import {
  documentShapeLine, documentsShownIn, downloadDocument, glyphName, setOpenDocument, type DocumentMeta,
} from "./document-data";
import { useCloseWhenOff } from "@/components/organisms/app-frame/OfflineDevice";

const PREVIEW = 3;

const rowCls = "group relative flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] leading-[18px] tracking-[0.015em] text-ink";
const smallButton = "tako-press inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-[13px] leading-[18px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";

const WaitingFile = () => <div aria-busy="true" className={rowCls} />;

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
  const [menuOpen, setMenuOpen] = useState(false);
  const openRef = useRef<HTMLButtonElement>(null);
  useLongPress(openRef, () => setMenuOpen(true), mode === "idle");
  const closeMenu = (refocus: boolean) => {
    setMenuOpen(false);
    if (refocus) openRef.current?.focus({ preventScroll: true });
  };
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
    const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") void rename();
      if (event.key === "Escape") { event.preventDefault(); setMode("idle"); setName(doc.title); }
    };
    return (
      <div data-files-row="rename" className={cn(rowCls, "flex-wrap")}>
        <span className="flex size-6 shrink-0 items-center justify-center"><FileKindIcon name={glyphName(doc.kind)} /></span>
        <input
          autoFocus
          aria-label={t("documents.rename.label")}
          value={name}
          maxLength={120}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={onKey}
          className="h-7 min-w-0 flex-1 rounded-lg bg-ink/[0.05] px-2 text-[13px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
        <button type="button" disabled={busy} onClick={() => { setMode("idle"); setName(doc.title); }} className={cn(smallButton, "text-ink-secondary hover:bg-ink/[0.06]")}>{t("common.cancel")}</button>
        <button type="button" disabled={busy || !name.trim()} onClick={() => void rename()} className={cn(smallButton, "bg-ink text-app hover:bg-ink/90")}>{t("common.save")}</button>
        {error && <p role="alert" className="w-full px-8 text-[12px] text-danger">{error}</p>}
      </div>
    );
  }

  if (mode === "delete") {
    return (
      <div data-files-row="delete" role="group" aria-label={t("documents.delete.ask", { title: doc.title })} className={cn(rowCls, "flex-wrap bg-ink/[0.035]")}>
        <span className="min-w-0 flex-1 text-pretty">{t("documents.delete.ask", { title: doc.title })}</span>
        <button type="button" disabled={busy} onClick={() => setMode("idle")} className={cn(smallButton, "text-ink-secondary hover:bg-ink/[0.06]")}>{t("common.cancel")}</button>
        <button type="button" disabled={busy} onClick={remove} className={cn(smallButton, "bg-danger text-white hover:brightness-110")}>{t("common.delete")}</button>
        {error && <p role="alert" className="w-full text-[12px] text-danger">{error}</p>}
      </div>
    );
  }

  return (
    <div data-files-row={doc.id} className="relative min-w-0">
      <button
        ref={openRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => onOpen(doc)}
        className={cn(rowCls, "cursor-pointer hover:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus", menuOpen && "bg-ink/[0.06]")}
      >
        <span className="flex size-6 shrink-0 items-center justify-center"><FileKindIcon name={glyphName(doc.kind)} /></span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span dir="auto" data-tip-clipped={menuOpen ? "" : doc.title} className="truncate">{doc.title}</span>
          <span className="truncate text-[12px] leading-4 text-ink-tertiary">{documentShapeLine(doc)} · {shortAge(doc.updatedAt, now)}</span>
        </span>
      </button>
      <FileRowMenu
        open={menuOpen}
        anchorRef={openRef}
        label={t("documents.menu", { title: doc.title })}
        onClose={closeMenu}
        items={[
          { key: "rename", label: t("documents.rename"), icon: <Pencil size={14} aria-hidden="true" />, onSelect: () => setMode("rename") },
          { key: "download", label: t("documents.download"), icon: <Download size={14} aria-hidden="true" />, onSelect: () => void download() },
          { key: "delete", label: t("common.delete"), icon: <Trash2 size={14} aria-hidden="true" />, separatorBefore: true, onSelect: () => setMode("delete") },
        ]}
      />
      {error && <p role="alert" className="px-10 pb-1 text-[12px] text-danger">{error}</p>}
    </div>
  );
}

const menuRows = (menu: HTMLElement | null) => (menu ? [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')] : []);

function FileRowMenu({ open, anchorRef, label, items, onClose }: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  label: string;
  items: SidebarMenuItem[];
  onClose: (refocus: boolean) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const motion = useMenuMotion(open);
  const [place, setPlace] = useState<{ left: number; top: number; origin: ReturnType<typeof menuOrigin> } | null>(null);
  const insideRef = useRef({ contains: (target: unknown) => Boolean(menuRef.current?.contains(target as Node)) });
  usePopoverDismiss(open, insideRef, () => onClose(true));
  useCloseWhenOff(open, onClose);

  useLayoutEffect(() => {
    if (!motion.shown) { setPlace(null); return; }
    const measure = () => {
      const anchor = anchorRef.current, menu = menuRef.current;
      if (!anchor || !menu) return;
      const box = anchor.getBoundingClientRect(), size = { width: menu.offsetWidth, height: menu.offsetHeight };
      const at = anchoredMenuPosition(box, size, { width: window.innerWidth, height: window.innerHeight }, getComputedStyle(anchor).direction === "rtl", "end");
      setPlace({ ...at, origin: menuOrigin(box, at, size) });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [motion.shown, anchorRef]);

  // a hidden sheet cannot take focus, so the first row waits until the menu is placed
  const placed = place !== null;
  useEffect(() => {
    if (open && placed) menuRows(menuRef.current)[0]?.focus({ preventScroll: true });
  }, [open, placed]);

  if (!motion.shown) return null;
  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      data-files-row-menu=""
      {...motion.exitProps}
      onKeyDown={(event) => {
        const list = menuRows(event.currentTarget);
        const next = nextMenuIndex(event.key, list.indexOf(document.activeElement as HTMLElement), list.length);
        if (next != null) { event.preventDefault(); list[next]?.focus(); return; }
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
        }
      }}
      style={{ ...place?.origin, position: "fixed", left: place?.left ?? 0, top: place?.top ?? 0, minWidth: 200, width: "max-content", visibility: place ? undefined : "hidden" }}
      className={cn(MENU_SHEET, "z-[60] overflow-hidden", motion.className)}
    >
      <MenuRows
        grok
        items={items}
        onItem={(item) => {
          onClose(true);
          item.onSelect();
        }}
      />
    </div>,
    document.body,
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
  return { documents, failed, askAgain, saves, open, expected: documents || failed ? 0 : Math.min(documentsShownIn(bot), PREVIEW) };
}

const NotRefreshed = ({ askAgain }: { askAgain: () => Promise<void> }) => <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction>;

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
          {failed && <NotRefreshed askAgain={askAgain} />}
          {documents.length > PREVIEW && <LabelAction data-panel-page="files" onClick={() => onOpen("files")}>{t("botPanel.library.viewAll")}</LabelAction>}
        </span>
      )}
    >
      {Array.from({ length: expected }, (_, at) => <WaitingFile key={at} />)}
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
        <NoteRow tone="danger">{t("documents.error.list")}</NoteRow>
        <button type="button" onClick={() => void askAgain()} className={cn(smallButton, "mx-2 mb-1 self-start bg-ink/[0.06] hover:bg-ink/[0.1]")}>{t("chat.retry")}</button>
      </Card>
    );
  }
  if (documents === null) return <div role="status" aria-label={t("documents.loading")} className="h-32 animate-pulse rounded-[12px] bg-ink/[0.04]" />;
  if (!documents.length) return <PanelEmpty data-panel-empty="files">{t("documents.empty", { name: bot.name })}</PanelEmpty>;
  return (
    <>
      {failed && <div className="flex justify-end px-3 pb-1"><NotRefreshed askAgain={askAgain} /></div>}
      <Card>
        {documents.map((doc) => <FileRow key={doc.id} bot={bot} doc={doc} now={now} saves={saves} onOpen={open} />)}
      </Card>
    </>
  );
}
