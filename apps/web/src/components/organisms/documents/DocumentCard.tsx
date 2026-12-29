import { useState } from "react";

import { cn } from "@/lib/cn";
import { phoneBridge } from "@/lib/phone-bridge";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { ApiError } from "@/state/api";
import { useDocumentToSave } from "@/state/server-data/bot-documents";
import { useStore, type Message } from "@/state/store";
import { Download, Forward, RotateCcw } from "@/icons";
import { Pressable } from "@/components/atoms/Pressable";
import { IconButton } from "@/components/atoms/IconButton";
import { FileKindIcon } from "@/components/atoms/icons/FileKindIcon";
import { MentionCardButton } from "@/components/organisms/attachments/MentionCardButton";
import { DocumentPage } from "./DocumentPage";
import { documentShapeLine, downloadDocument, glyphName, type ChatDocumentCard, type DocumentWithContent } from "./document-data";
import { Problem } from "@/components/molecules/Problem";

function Peek({ card }: { card: ChatDocumentCard }) {
  if (card.kind === "markdown" && card.lines?.length) {
    return (
      <span aria-hidden="true" data-document-peek="markdown" className={cn(PEEK, "block px-3 py-2")}>
        {card.lines.map((line, index) => (
          <span key={index} dir="auto" className={cn("block truncate", index === 0 ? "text-ink" : "text-ink-secondary")}>{line}</span>
        ))}
      </span>
    );
  }
  if (card.kind === "sheet" && card.grid?.length) {
    const columns = Math.max(1, card.grid[0]?.length ?? 1);
    return (
      <span aria-hidden="true" data-document-peek="sheet" className={cn(PEEK, "grid text-small leading-6.5 tabular-nums")} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {card.grid.map((row, at) => row.map((cell, index) => (
          <span key={`${at}:${index}`} className={cn("truncate px-3", at === 0 ? "font-medium text-ink-secondary" : "text-ink shadow-[inset_0_0.5px_0_color-mix(in_srgb,var(--color-ink)_8%,transparent)]")}>{cell}</span>
        )))}
      </span>
    );
  }
  return null;
}

const PEEK =
  "pointer-events-none mx-1 mb-1 max-h-[108px] overflow-hidden rounded-menu bg-quiet text-label leading-5 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]";

function DownloadButton({ card }: { card: ChatDocumentCard }) {
  const readWhole = useDocumentToSave(card.botId);
  const [state, setState] = useState<"idle" | "saving" | { failed: string }>("idle");
  const download = async () => {
    setState("saving");
    const fail = (error: unknown, words: string) => {
      console.warn("document download failed", error);
      setState({ failed: words });
    };
    let file: DocumentWithContent;
    try {
      file = await readWhole(card.id);
    } catch (error) {
      const gone = error instanceof ApiError && error.status === 404;
      return fail(error, gone ? t("documents.error.load") : friendlyError(error, t("documents.error.load")));
    }
    try {
      await downloadDocument(file);
      setState("idle");
    } catch (error) {
      fail(error, friendlyError(error, t("documents.error.save")));
    }
  };
  const failed = typeof state === "object" ? state.failed : null;
  const label = failed ?? t("attach.downloadAria", { name: card.title });
  return <>
    <IconButton data-document-download={card.id} label={label} busy={state === "saving"} onClick={() => void download()} className="absolute end-3.5 top-3.5">
      {failed ? <RotateCcw size={14} className="text-danger" /> : <Download size={14} />}
    </IconButton>
    <Problem at="inline" className="px-3 pt-1">{failed}</Problem>
  </>;
}

export function DocumentCard({ message, threadId, onForward }: { message: Message; threadId?: string; onForward?: () => void }) {
  const { dispatch, state } = useStore();
  const refsOffered = Boolean(state.config?.references);
  const mentionable = Boolean(threadId) && refsOffered;
  const card = message.document;
  if (!card) return null;
  const open = () => {
    const phone = phoneBridge();
    const bot = phone && state.bots.find((entry) => entry.id === card.botId);
    if (phone && bot) {
      phone.haptic("light");
      const onClose = () => {};
      const show = (title: string) => phone.view({ kind: "page", title, body: <div className="px-3 pb-6"><DocumentPage titleIsAbove bot={bot} id={card.id} name={card.title} onTitle={(now) => { if (now !== title) show(now); }} /></div> }, onClose);
      show(card.title);
      return;
    }
    dispatch({ type: "openTab", tab: { kind: "document", botId: card.botId, documentId: card.id, name: card.title } });
  };
  const shape = documentShapeLine(card);
  return (
    <div className="relative w-full max-w-md">
      <Pressable
        data-document-card={card.id}
        onClick={open}
        aria-label={t("documents.openNamed", { title: card.title })}
        className="tako-press-soft group block w-full max-w-md rounded-card bg-(--chat-card) p-1 text-start transition-[background-color] duration-150 ease-out ready:hover:bg-[color-mix(in_srgb,var(--chat-card),var(--color-ink)_3%)]"
      >
        <span className="flex min-w-0 items-center gap-2.5 px-2.5 py-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-field bg-ink/[0.05]"><FileKindIcon name={glyphName(card.kind)} /></span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span dir="auto" className="truncate text-body font-medium text-ink">{card.title}</span>
            <span className="truncate text-small text-ink-tertiary">
              {card.change === "updated" ? `${t("documents.updated")} · ${shape}` : shape}
            </span>
          </span>
          <span className="inline-flex h-7 shrink-0 items-center rounded-full bg-fill px-3 text-label font-medium text-ink transition-[background-color] duration-150 ease-out group-hover:bg-fill-hover">
            {t("documents.open")}
          </span>
          <span aria-hidden="true" className="size-8 shrink-0" />
          {onForward && <span aria-hidden="true" className="size-8 shrink-0" />}
          {mentionable && <span aria-hidden="true" className="size-8 shrink-0" />}
        </span>
        <Peek card={card} />
      </Pressable>
      <DownloadButton card={card} />
      {onForward && (
        <IconButton label={t("chat.forward")} onClick={onForward} className={cn("absolute top-3.5", mentionable ? "end-[82px]" : "end-12")}>
          <Forward size={15} className="rtl:-scale-x-100" />
        </IconButton>
      )}
      {mentionable && threadId && <MentionCardButton threadId={threadId} value={{ kind: "document", id: card.id, botId: card.botId, label: card.title }} />}
    </div>
  );
}
