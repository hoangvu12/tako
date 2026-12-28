import { useRef } from "react";
import { ChevronDown, Pencil, Trash2 } from "@/icons";
import { t } from "@/lib/i18n";
import { TextButton } from "@/components/atoms/TextButton";
import { Pressable } from "@/components/atoms/Pressable";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";
import { Popover } from "@/components/molecules/Popover";
import { JOINED_ARROW } from "@/components/organisms/message-cards/AllowAllMenu";
import type { PictureMarks } from "./PictureMarking";

function EditList({ marks }: { marks: PictureMarks }) {
  const { edits } = marks;
  return (
    <>
      <div className="flex min-h-6 shrink-0 items-center justify-between ps-2 pt-0.5 pb-1 text-[12px] leading-4 text-ink-secondary">
        <span>{t(edits.length === 1 ? "attach.markUp.count.one" : "attach.markUp.count.many", { count: edits.length })}</span>
        <TextButton size="small" onClick={marks.clear}>{t("attach.markUp.clear")}</TextButton>
      </div>
      {edits.map((edit) => (
        <div key={edit.ids[0]} className="flex min-h-8 shrink-0 items-center rounded-[10px] pe-[5px] hover:bg-menu-hover focus-within:bg-menu-hover">
          {edit.kind === "drawing" ? (
            <span className="flex min-w-0 flex-1 items-center gap-[9px] px-1.5">
              <span className="flex size-[18px] shrink-0 items-center justify-center" style={{ color: edit.colour }}><Pencil size={12} /></span>
              <span className="truncate">{t("attach.markUp.drawing")}</span>
            </span>
          ) : (
            <Pressable onClick={() => marks.openNote(edit.mark)} className="flex min-h-8 min-w-0 flex-1 items-center gap-[9px] rounded-[10px] px-1.5 text-start">
              <span className="flex size-[18px] shrink-0 items-center justify-center rounded-[5px] text-[12px] font-semibold text-white" style={{ backgroundColor: edit.mark.colour }}>{edit.number}</span>
              <span dir="auto" className="truncate">{edit.mark.note}</span>
            </Pressable>
          )}
          <IconButton size="tight" onClick={() => marks.remove(edit.ids)} label={t("attach.markUp.remove")}><Trash2 size={12} className="text-danger" /></IconButton>
        </div>
      ))}
    </>
  );
}

export function PictureMarkActions({ marks, ready }: { marks: PictureMarks; ready: boolean }) {
  const { edits, listed, setListed, sending } = marks;
  const group = useRef<HTMLDivElement>(null);
  const editsButton = useRef<HTMLButtonElement>(null);
  if (edits.length === 0) {
    return (
      <IconButton look="floating" size="card" onClick={marks.toggleDrawing} disabled={!ready} pressed={marks.drawing} label={t(marks.drawing ? "attach.markUp.done" : "attach.markUp")}>
        <Pencil size={16} className={marks.drawing ? "text-accent-text" : undefined} />
      </IconButton>
    );
  }
  return (
    <div ref={group}>
      <div className="flex touch:h-11">
        <Button size="card" look="primary" joinsMenu onClick={marks.send} busy={sending} disabled={!ready}>
          <span className="flex items-center gap-1.5">
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-current/[0.24] px-1.5 text-small font-semibold tabular-nums">{edits.length}</span>
            {t("chat.send")}
          </span>
        </Button>
        <button ref={editsButton} type="button" onClick={() => setListed(!listed && !sending)} aria-disabled={sending} aria-haspopup="dialog" aria-expanded={listed} aria-label={t("attach.markUp.edits")} title={t("attach.markUp.edits")}
          className={JOINED_ARROW}>
          <ChevronDown size={12} />
        </button>
      </div>
      <Popover open={listed && !sending} onClose={(refocus) => { setListed(false); if (refocus) editsButton.current?.focus(); }} anchor={group} label={t("attach.markUp.edits")} initialFocus="content" data-picture-edits="">
        <div className="flex max-h-[60vh] w-max min-w-[min(260px,calc(100vw-112px))] max-w-[min(400px,calc(100vw-112px))] flex-col overflow-y-auto p-1.5 text-[14px] leading-5 text-ink">
          <EditList marks={marks} />
        </div>
      </Popover>
    </div>
  );
}
