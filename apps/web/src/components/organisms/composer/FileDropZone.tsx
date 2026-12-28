import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/atoms/icons/Icon";
import { chatPane, isDropForChat } from "@/lib/chat-pane";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export function FileDropZone({ onFiles, onDraggingChange }: { onFiles: (files: File[]) => void; onDraggingChange: (dragging: boolean) => void }) {
  const [dragging, setDragging] = useState(false);
  const [pane, setPane] = useState<DOMRect | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const drop = useEffectEvent(onFiles);
  const change = useEffectEvent((next: boolean) => { setDragging(next); onDraggingChange(next); });

  useEffect(() => {
    const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const isForThisChat = (event: DragEvent) => isDropForChat(chatPane(anchor.current), event.target);
    const onEnter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      setPane(chatPane(anchor.current)?.getBoundingClientRect() ?? null);
      change(isForThisChat(event));
    };
    const onLeave = (event: DragEvent) => {
      const leftTheWindow = event.relatedTarget === null;
      if (leftTheWindow) change(false);
    };
    const keepBrowserFromOpeningTheFile = (event: DragEvent) => { if (carriesFiles(event)) event.preventDefault(); };
    const onDrop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      change(false);
      if (isForThisChat(event)) drop(Array.from(event.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", keepBrowserFromOpeningTheFile);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", keepBrowserFromOpeningTheFile);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  return (
    <>
      <span ref={anchor} hidden />
      {dragging && createPortal(
        <div
          style={pane ? { top: pane.top + 8, left: pane.left + 8, width: pane.width - 16, height: pane.height - 16 } : undefined}
          className={cn("composer-drop pointer-events-none fixed z-dialog flex flex-col items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-dashed border-ink/25 bg-[color-mix(in_srgb,var(--color-app)_88%,transparent)] backdrop-blur-md", !pane && "inset-2")}
        >
          <span className="relative flex rounded-xl bg-composer p-2.5 text-ink shadow-(--composer-drop-edge)" aria-hidden="true">
            <span className="flex size-[22px] items-center justify-center"><Icon name="camera" size={18} /></span>
          </span>
          <span className="relative text-body font-semibold text-ink">{t("composer.dropToAttach")}</span>
        </div>,
        document.body,
      )}
    </>
  );
}
