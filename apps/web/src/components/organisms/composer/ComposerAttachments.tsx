import { formatBytes } from "@/lib/format-bytes";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { ClipboardPaste, MessageSquareText, RotateCcw, X } from "@/icons";
import { IconButton } from "@/components/atoms/IconButton";
import { Pressable } from "@/components/atoms/Pressable";
import { Icon } from "@/components/atoms/icons/Icon";
import { cn } from "@/lib/cn";
import type { AttachNotice } from "@/lib/intake-files";
import {
  attachmentImageUrl,
  type Attachment,
  type PasteAttachment,
} from "@/lib/composer-attachments";
import { FileGlyph } from "@/components/organisms/attachments/FileGlyph";
import { previewImage } from "@/components/organisms/attachments/AttachmentThumbnail";
import { AttachmentPreviewDialog } from "@/components/organisms/picture-viewer/ImagePreviewDialog";
import type { ViewerImage } from "@/components/organisms/attachments/MessageImages";
import { movesLess } from "./composer-wrap";
import { rememberImageSize } from "@/lib/image-cache";
import { t } from "@/lib/i18n";
import { UploadRing } from "./UploadRing";

const GLOW_MS = 1_200;

function attachmentLabel(attachment: Attachment): string {
  return attachment.kind === "paste" ? t("composer.pastedText") : attachment.name;
}

function pasteSummary({ lines, size }: PasteAttachment): string {
  return `${t(lines === 1 ? "scriptCard.lines.one" : "scriptCard.lines.other", { count: lines })}, ${formatBytes(size)}`;
}

function AttachmentGlow({ lit }: { lit: boolean }) {
  return (
    <span aria-hidden="true" data-attachment-glow={lit ? "" : undefined}
      className={cn("pointer-events-none absolute inset-0 rounded-[inherit] inset-ring-[1.5px] inset-ring-accent transition-opacity ease-out",
        lit ? "opacity-100 duration-[120ms]" : "opacity-0 duration-[700ms]")} />
  );
}

function useLitAttachments(items: readonly Attachment[], flash: { id: string; at: number } | null | undefined, row: RefObject<HTMLDivElement | null>): { ids: ReadonlySet<string>; added: string | null } {
  const known = useRef<Set<string> | null>(null);
  const [lit, setLit] = useState<{ ids: ReadonlySet<string>; added: string | null }>({ ids: new Set(), added: null });
  const timer = useRef(0);
  const light = (ids: string[], added: string | null) => {
    setLit({ ids: new Set(ids), added });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLit((now) => ({ ids: new Set(), added: now.added })), GLOW_MS);
    const last = row.current?.querySelector<HTMLElement>(`[data-attachment-id="${CSS.escape(ids.at(-1)!)}"]`);
    last?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: movesLess() ? "auto" : "smooth" });
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    const ids = items.map((a) => a.id);
    const before = known.current;
    known.current = new Set(ids);
    if (!before) return;
    const fresh = ids.filter((id) => !before.has(id));
    if (fresh.length) light(fresh, fresh.at(-1)!);
  }, [items]);
  useLayoutEffect(() => {
    if (flash && known.current?.has(flash.id)) light([flash.id], null);
  }, [flash]);
  return lit;
}

function useOverflows(row: RefObject<HTMLDivElement | null>, count: number): { overflows: boolean; start: boolean; end: boolean } {
  const [edges, setEdges] = useState({ overflows: false, start: false, end: false });
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) { setEdges({ overflows: false, start: false, end: false }); return; }
    const measure = () => {
      const isRightToLeft = el.scrollLeft < 0, left = isRightToLeft ? -el.scrollLeft : el.scrollLeft, hidden = el.scrollWidth - el.clientWidth;
      const next = { overflows: hidden > 1, start: left > 1, end: left < hidden - 1 };
      setEdges((now) => now.overflows === next.overflows && now.start === next.start && now.end === next.end ? now : next);
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => { el.removeEventListener("scroll", measure); observer.disconnect(); };
  }, [row, count]);
  return edges;
}

function edgeFade(edges: { start: boolean; end: boolean }): CSSProperties | undefined {
  if (!edges.start && !edges.end) return undefined;
  const mask = `linear-gradient(to right, ${edges.start ? "transparent, #000 32px" : "#000"}, ${edges.end ? "#000 calc(100% - 32px), transparent" : "#000"})`;
  return { maskImage: mask, WebkitMaskImage: mask };
}

const TILE_REMOVE = "opacity-0 transition-[opacity,background-color] duration-[120ms] ease-[ease] group-hover/tile:opacity-100 focus-visible:opacity-100 touch:opacity-100";
const CARD = "group/tile relative flex h-14 w-[calc(50%-4px)] min-w-[220px] max-w-[354px] shrink-0 items-center gap-2 rounded-field bg-composer p-2 shadow-(--composer-card-shadow)";

export function ComposerAttachmentStrip({ items, onRemove, onRetry, onDisplayInChatBox, onNotice, flash }: {
  items: Attachment[];
  flash?: { id: string; at: number } | null;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  onDisplayInChatBox: (attachment: PasteAttachment) => void;
  onNotice: (notice: AttachNotice | null) => void;
}) {
  const [preview, setPreview] = useState<{ images: ViewerImage[]; index: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const shown = items.length > 0;
  useLayoutEffect(() => {
    const strip = ref.current;
    const content = strip?.parentElement;
    const shell = content?.parentElement;
    if (!shown || !strip || !content || !shell || shell.dataset.snap !== undefined || movesLess()) return;
    const style = getComputedStyle(shell);
    const grow = content.offsetHeight + (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0) - shell.offsetHeight;
    if (grow <= 0) return;
    const easing = getComputedStyle(document.documentElement).getPropertyValue("--tako-ease-spring").trim() || "ease-out";
    strip.animate([{ transform: `translateY(${grow}px)` }, { transform: "none" }], { duration: 300, easing });
    strip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" });
  }, [shown]);
  const row = useRef<HTMLDivElement>(null);
  const lit = useLitAttachments(items, flash, row);
  const edges = useOverflows(row, items.length);
  const added = lit.added ? items.find((a) => a.id === lit.added) : undefined;
  if (!shown) return null;
  const images = items.flatMap((a) => {
    if (a.kind !== "image") return [];
    const image = previewImage(a.path, a.name);
    const src = image?.src ?? a.previewUrl;
    return src ? [{ id: a.id, image: { ...(image ?? { src, name: a.name }), waitingAttachmentId: a.id } }] : [];
  });
  const remove = (id: string) => { onNotice(null); onRemove(id); };
  const retry = (id: string) => { onNotice(null); onRetry(id); };
  const removeByKey = (id: string) => (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.key !== "Backspace" && event.key !== "Delete")) return;
    event.preventDefault();
    const field = event.currentTarget.closest("[data-tour=composer]")?.querySelector("textarea");
    remove(id);
    field?.focus();
  };
  return (
    <div ref={ref} data-composer-strip className="mt-0.5 mb-0.5 flex min-w-0 flex-col gap-1">
      {edges.overflows && <p data-composer-attachment-count className="px-0.5 text-note leading-[14px] text-ink/56">{t("composer.attach.count", { count: items.length })}</p>}
      <span role="status" className="sr-only">{added ? t("composer.attach.added", { name: attachmentLabel(added), count: items.length }) : ""}</span>
      <div ref={row} data-composer-attachments data-edge-start={edges.start ? "" : undefined} data-edge-end={edges.end ? "" : undefined} style={edgeFade(edges)} role="list" aria-label={t("attach.gallery")} className="pointer-events-none -mx-[9px] -mt-1.5 -mb-[18px] flex min-w-0 flex-nowrap gap-2 overflow-x-auto px-[9px] pt-1.5 pb-[18px] [scrollbar-width:none] *:pointer-events-auto">
        {items.map((a) => a.kind === "image" ? (
          <div key={a.id} role="listitem" aria-label={a.failed ? `${a.name}, ${t("attach.uploadFailed")}` : a.name} data-composer-attachment data-attachment-id={a.id} data-attachment-kind="image" data-attachment-failed={a.failed ? "" : undefined} aria-busy={a.uploading || undefined} onKeyDown={removeByKey(a.id)}
            className="group/tile relative size-14 shrink-0 overflow-hidden rounded-field border-[0.5px] border-ink/12 bg-composer">
            <Pressable
              data-attachment-action="preview"
              onClick={() => {
                const index = images.findIndex((entry) => entry.id === a.id);
                if (index >= 0) setPreview({ images: images.map((entry) => entry.image), index });
              }}
              aria-label={t("attach.openFullScreen")}
              className="block size-full rounded-[inherit] transition-[filter] duration-[160ms] ease-[ease] hover:brightness-[1.04] focus-visible:inset-ring-2 focus-visible:inset-ring-focus"
            >
              <img src={attachmentImageUrl(a.path) ?? a.previewUrl} alt="" loading="eager" fetchPriority="high"
                onLoad={(event) => rememberImageSize(event.currentTarget.getAttribute("src") ?? "", { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
                className={cn("block size-full object-cover transition-opacity duration-[180ms] ease-[ease]", (a.uploading || a.failed) && "opacity-60")} />
            </Pressable>
            <UploadRing id={a.id} name={a.name} uploading={Boolean(a.uploading)} failed={Boolean(a.failed)} radius={9.5}
              percentClassName="end-1 bottom-1 rounded-[5px] bg-(--composer-picture-note) px-1 text-[10px] leading-[14px] font-medium text-(--composer-picture-note-ink)" />
            {a.failed && (
              <IconButton look="primary" size="row" data-attachment-action="retry" label={t("attach.retryNamed", { name: a.name })} title={t("attach.uploadFailed")} onClick={() => retry(a.id)} className="absolute inset-0 m-auto">
                <RotateCcw size={14} strokeWidth={2} />
              </IconButton>
            )}
            <AttachmentGlow lit={lit.ids.has(a.id)} />
            <Pressable data-attachment-action="remove" onClick={() => remove(a.id)} aria-label={t("attach.removeNamed", { name: a.name })}
              className={cn("absolute end-0.5 top-0.5 touch:after:absolute touch:after:-inset-1 flex size-5 items-center justify-center rounded-full bg-ink text-app hover:bg-[color-mix(in_srgb,var(--color-ink),white_12%)]", !a.failed && TILE_REMOVE)}>
              <Icon name="close" size={12} />
            </Pressable>
          </div>
        ) : (
          <div key={a.id} role="listitem" aria-label={attachmentLabel(a)} title={a.kind === "paste" ? undefined : a.path || undefined}
            data-composer-attachment data-attachment-id={a.id} data-attachment-kind={a.kind} aria-busy={(a.kind === "file" && a.uploading) || undefined} onKeyDown={removeByKey(a.id)} className={CARD}>
            <AttachmentGlow lit={lit.ids.has(a.id)} />
            <span className="flex size-10 shrink-0 items-center justify-center">
              {a.kind === "paste" ? (
                <span className="chat-file-glyph flex h-10 w-8 items-center justify-center rounded-square bg-composer text-ink/40" aria-hidden="true"><ClipboardPaste size={14} strokeWidth={1.75} /></span>
              ) : <FileGlyph name={a.name} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body font-medium text-ink">{attachmentLabel(a)}</span>
              <span className="block truncate text-label text-ink/68">{a.kind === "paste" ? pasteSummary(a) : a.failed ? t("attach.uploadFailed") : formatBytes(a.size)}</span>
            </span>
            {a.kind === "file" && (
              <UploadRing id={a.id} name={a.name} uploading={Boolean(a.uploading)} failed={Boolean(a.failed)} radius={10}
                percentClassName="end-2.5 bottom-1.5 text-note leading-[14px] font-medium text-ink/56" />
            )}
            <span className={cn("flex shrink-0 items-center", !(a.kind === "file" && a.failed) && TILE_REMOVE)}>
              {a.kind === "file" && a.failed && (
                <IconButton label={t("attach.retryNamed", { name: a.name })} onClick={() => retry(a.id)}><RotateCcw size={16} strokeWidth={1.75} /></IconButton>
              )}
              {a.kind === "paste" && (
                <IconButton label={t("composer.displayPasted")} onClick={() => onDisplayInChatBox(a)}><MessageSquareText size={16} strokeWidth={1.75} /></IconButton>
              )}
              <IconButton label={t("attach.removeNamed", { name: attachmentLabel(a) })} onClick={() => remove(a.id)}><X size={16} strokeWidth={1.75} /></IconButton>
            </span>
          </div>
        ))}
      </div>
      {preview && <AttachmentPreviewDialog image={preview.images[preview.index]!} images={preview.images} initialIndex={preview.index} onClose={() => setPreview(null)} />}
    </div>
  );
}
