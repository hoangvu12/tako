import { useState, type ReactNode } from "react";

import type { MenuRow } from "@/components/molecules/Menu";
import { TableDialog } from "@/components/molecules/RichTable";
import { MessageFolderFiles } from "@/components/organisms/attachments/FolderFiles";
import { useFilePreview } from "@/components/organisms/attachments/HtmlFilePreview";
import { savePicture } from "@/components/organisms/attachments/message-file";
import { saveFailureText, useLocalFileSave } from "@/components/organisms/attachments/use-file-save";
import { VideoAttachment } from "@/components/organisms/attachments/VideoAttachment";
import { downloadDocument } from "@/components/organisms/documents/document-data";
import { useShowDocument } from "@/components/organisms/documents/use-show-document";
import { openForward } from "@/components/organisms/forward/open";
import { Copy, Download, Forward, MessageSquare, Pin, PinOff } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { copyText } from "@/lib/copy-text";
import { landOnSearchHit } from "@/lib/focus-message";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { useDocumentToSave } from "@/state/server-data/bot-documents";
import type { Library } from "@/state/server-data/library";
import type { Bot } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import type { ForwardedPart } from "../../../../../../packages/shared/forwarded";
import type { SentThing } from "../../../../../../packages/shared/sent-things";
import { nameOf, writer } from "./library-words";

const ICON = { size: 16, strokeWidth: 1.6 } as const;

export interface Shelf extends Pick<Library, "pin"> {
  bot: Pick<Bot, "id" | "name">;
  locale: string;
  words: string;
  hasBotToForwardTo: boolean;
  showPicture(id: string): void;
}

export interface UsedThing {
  open(): void;
  menu: MenuRow[];
  problem: string | undefined;
  isFolder: boolean;
  window: ReactNode;
}

function Film({ thing, onClose }: { thing: SentThing & { kind: "video" }; onClose: () => void }) {
  return (
    <TableDialog title={thing.name} onClose={onClose}>
      {thing.stored
        ? <video src={`/api/attachments/${encodeURIComponent(thing.stored)}`} controls autoPlay playsInline aria-label={thing.name} className="block max-h-[70vh] w-full rounded-xl bg-black" />
        : <VideoAttachment file={{ path: thing.path, name: thing.name, linked: true, private: true }} message={thing.place!} />}
    </TableDialog>
  );
}

function partOf(thing: SentThing): ForwardedPart | undefined {
  switch (thing.kind) {
    case "page": case "document": return undefined;
    case "link": return { url: thing.url };
    case "written-picture": return { offset: thing.offset };
    default: return { path: thing.path };
  }
}

export function useThing(thing: SentThing, { bot, hasBotToForwardTo, pin, showPicture }: Shelf, { pinProblem, pictureSrc }: { pinProblem?: string; pictureSrc?: string }): UsedThing {
  const { state, dispatch } = useStoreRef();
  const { place } = thing, name = nameOf(thing);
  const filePath = thing.kind === "file" || thing.kind === "video" ? thing.path : "";
  const save = useLocalFileSave(filePath, name, place);
  const preview = useFilePreview(filePath, name, thing.kind === "file" ? place : undefined);
  const wholeDocument = useDocumentToSave(bot.id), showDocument = useShowDocument();
  const [problem, setProblem] = useState(""), [isWatching, setWatching] = useState(false), [isFolded, setFolded] = useState(false);

  const attempt = (work: () => Promise<unknown>, otherwise: string) => {
    setProblem("");
    work().catch((reason: unknown) => setProblem(friendlyError(reason, otherwise)));
  };
  const showInChat = place && (() => attempt(async () => {
    await landOnSearchHit({ botId: bot.id, ...place, onActivePath: true }, state(), dispatch, phoneApp());
    if (phoneApp()) dispatch({ type: "toggleSettings", open: false });
  }, t("common.loadFailed")));
  const forward = place && hasBotToForwardTo && !(thing.kind === "page" && thing.source !== "html") && (() => openForward({
    threadId: place.threadId, messageId: place.messageId, part: partOf(thing), botId: bot.id, saidBy: writer(thing, bot.name), words: name,
  }));
  const download = pictureSrc ? () => attempt(() => savePicture(pictureSrc, name), t("attach.downloadFailed"))
    : thing.kind === "document" ? () => attempt(async () => downloadDocument(await wholeDocument(thing.document.id)), t("attach.downloadFailed"))
    : filePath ? () => { setFolded(false); void save.save(); }
    : undefined;
  const copyLink = thing.kind === "link" && (async () => {
    setProblem("");
    if (await copyText(thing.url) !== "copied") setProblem(t("common.copyFailed"));
  });
  const open = () => {
    if (thing.kind === "link") return void openExternalLink(thing.url);
    if (pictureSrc) return showPicture(thing.id);
    if (thing.kind === "document") return showDocument({ botId: bot.id, id: thing.document.id, title: thing.document.title });
    if (thing.kind === "video") return setWatching(true);
    if (thing.kind === "page") return showInChat?.();
    if (preview.opens) return preview.show();
    if (save.folder && !isFolded) return setFolded(true);
    download?.();
  };
  const menu: (MenuRow | false | undefined)[] = [
    showInChat && { key: "chat", label: t("botPanel.library.showInChat"), icon: <MessageSquare {...ICON} />, onSelect: showInChat },
    forward && { key: "forward", label: t("chat.forward"), icon: <Forward {...ICON} className="rtl:-scale-x-100" />, onSelect: forward },
    copyLink && { key: "copy", label: t("task.copyLink"), icon: <Copy {...ICON} />, onSelect: () => void copyLink() },
    download && { key: "download", label: t("documents.download"), icon: <Download {...ICON} />, onSelect: download },
    { key: "pin", label: t(thing.pinned ? "botPanel.library.unpin" : "botPanel.library.pin"), icon: thing.pinned ? <PinOff {...ICON} /> : <Pin {...ICON} />, onSelect: () => pin(thing) },
  ];
  return {
    open,
    menu: menu.filter((row) => row !== false && row !== undefined),
    problem: problem || (save.state === "failed" ? saveFailureText(save) : pinProblem),
    isFolder: save.folder !== null,
    window: <>{save.folder && !isFolded && place && <div className="pb-1.5 ps-[58px] pe-2"><MessageFolderFiles folderPath={filePath} listing={save.folder} message={place} /></div>}{preview.dialog}{isWatching && thing.kind === "video" && <Film thing={thing} onClose={() => setWatching(false)} />}</>,
  };
}
