import { memo, useCallback, useState, type MouseEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useElapsed } from "@/lib/app-loading";
import { cn } from "@/lib/cn";
import { leaveCaretInComposer } from "@/lib/composer-focus";
import { t } from "@/lib/i18n";
import { DURATION, EASE_OUT, SPRING } from "@/lib/motion-presets";
import { useMediaQuery } from "@/lib/use-media-query";
import { useStore, type Bot } from "@/state/store";
import type { DesignSummary } from "../../../../../packages/shared/design/design";
import { designPicturePath } from "../../../../../packages/shared/design/routes";
import { Ellipsis, Pencil, Trash2 } from "../../icons";
import { buttonCls, Card, NoteRow, PanelEmpty } from "../bot-panel/rows";
import { ELEVATED_FLOAT, ELEVATED_HOVER } from "../elevated";
import { PANEL_DOCKS_AT } from "../SideColumn";
import { SidebarPopoverMenu } from "../SidebarPopoverMenu";
import { threadUpdatedLabel, useRelativeNow } from "../SidebarThreadRow";
import { useMotionReduced } from "../ui/SheetMotion";
import { DesignCanvas } from "./CanvasStage";
import { DeleteDesign, RenameDesign } from "./design-dialogs";
import { readDesigns, useDesigns } from "./design-list";
import { openCanvas } from "./open-canvas";
import { whyUnread } from "./why-unread";

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(130px,calc(50%-6px)),1fr))] gap-x-3 gap-y-4";
const TILE = "block aspect-[7/5] w-full overflow-hidden rounded-xl";
const FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0, transition: { duration: DURATION.fast } },
  transition: { duration: DURATION.base, ease: EASE_OUT, layout: SPRING.layout },
};

export function DesignsTab({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const read = useDesigns(bot.id);
  const besideTheChat = useMediaQuery(`(min-width: ${PANEL_DOCKS_AT}px)`, true);
  const [renaming, setRenaming] = useState<DesignSummary | null>(null);
  const [deleting, setDeleting] = useState<DesignSummary | null>(null);
  const open = useCallback(({ id, name, revision }: DesignSummary, event: MouseEvent<HTMLElement>) => {
    if (!besideTheChat) dispatch({ type: "toggleSettings", open: false });
    openCanvas({ openedFromChatId: bot.id, botId: bot.id, designId: id, name, revision, screensToShowFirst: [], returnFocusTo: event.detail === 0 ? event.currentTarget : null });
  }, [bot.id, besideTheChat, dispatch]);
  const shows = read === null ? "reading" : "failedBecause" in read ? "failed" : read.length ? "designs" : "empty";
  const why = read && "failedBecause" in read ? whyUnread(bot, read.failedBecause) : "";

  return (
    <div className="relative">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div key={shows} data-designs={shows} {...FADE}>
          {shows === "reading" && <Reading />}
          {shows === "failed" && (
            <Card>
              <NoteRow tone="danger">{t("design.list.failed")}</NoteRow>
              {why && <NoteRow>{why}</NoteRow>}
              <button type="button" onClick={() => readDesigns(bot.id)} className={cn(buttonCls, "mx-2 mb-1 self-start")}>{t("common.tryAgain")}</button>
            </Card>
          )}
          {shows === "empty" && <PanelEmpty data-panel-empty="designs" art="notebook" title={t("design.list.empty")}>{t("design.list.emptyHint", { name: bot.name })}</PanelEmpty>}
          {Array.isArray(read) && read.length > 0 && (
            <Designs botId={bot.id} designs={read} editable={bot.yourAccess !== "view"} onOpen={open} onRename={setRenaming} onDelete={setDeleting} />
          )}
        </motion.div>
      </AnimatePresence>
      <AnimatePresence>
        {renaming && <RenameDesign key={renaming.id} botId={bot.id} design={renaming} onClose={() => setRenaming(null)} />}
      </AnimatePresence>
      <DeleteDesign botId={bot.id} design={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function Reading() {
  const slow = useElapsed(1000);
  return slow && (
    <div role="status" aria-label={t("design.list.reading")} className={GRID}>
      {[0, 1, 2, 3].map((tile) => <span key={tile} className={cn(TILE, "bg-ink/[0.06] motion-safe:animate-pulse")} />)}
    </div>
  );
}

interface Actions {
  onOpen: (design: DesignSummary, event: MouseEvent<HTMLElement>) => void;
  onRename: (design: DesignSummary) => void;
  onDelete: (design: DesignSummary) => void;
}

const Designs = memo(function Designs({ designs, ...rest }: { botId: string; designs: DesignSummary[]; editable: boolean } & Actions) {
  const now = useRelativeNow();
  const reduced = useMotionReduced();
  const order = designs.map(({ id }) => id).join();
  return (
    <ul className={cn(GRID, "relative [overflow-anchor:none]")}>
      <AnimatePresence initial={false} mode="popLayout">
        {designs.map((design) => (
          <motion.li key={design.id} data-design={design.id} layout={reduced ? false : "position"} layoutDependency={order} {...FADE} className="group relative min-w-0">
            <Tile design={design} when={threadUpdatedLabel(design.updatedAt, now)} {...rest} />
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
});

const Tile = memo(function Tile({ botId, design, when, editable, onOpen, onRename, onDelete }: { botId: string; design: DesignSummary; when: string; editable: boolean } & Actions) {
  return (
    <>
      <button
        type="button"
        onPointerEnter={() => void DesignCanvas.preload().catch(() => undefined)}
        onMouseDown={leaveCaretInComposer}
        onClick={(event) => onOpen(design, event)}
        className="group/open flex w-full cursor-pointer flex-col text-start focus-visible:outline-none"
      >
        <span className={cn(TILE, "bg-canvas transition-colors duration-[120ms] group-hover:bg-[color-mix(in_srgb,var(--color-canvas),var(--color-ink)_10%)] group-focus-visible/open:ring-2 group-focus-visible/open:ring-focus")}>
          <Picture botId={botId} design={design} />
        </span>
        <span dir="auto" data-tip-clipped={design.name} className="mt-2 max-w-full truncate px-0.5 text-[14px] font-medium leading-5 text-ink">{design.name}</span>
        <span className="max-w-full truncate px-0.5 text-[13px] leading-[18px] text-ink-secondary">{when}</span>
      </button>
      {editable && (
        <div className="absolute end-1.5 top-1.5 opacity-0 transition-opacity duration-[120ms] focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100 touch:opacity-100">
          <SidebarPopoverMenu
            grok
            align="end"
            ariaLabel={t("design.list.menu", { name: design.name })}
            triggerClassName={cn("flex size-7 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus touch:size-9", ELEVATED_FLOAT, ELEVATED_HOVER)}
            renderTrigger={() => <Ellipsis size={14} aria-hidden="true" />}
            items={[
              { key: "rename", label: t("design.list.rename"), icon: <Pencil size={14} aria-hidden="true" />, onSelect: () => onRename(design) },
              { key: "delete", label: t("common.delete"), icon: <Trash2 size={14} aria-hidden="true" />, separatorBefore: true, onSelect: () => onDelete(design) },
            ]}
          />
        </div>
      )}
    </>
  );
});

function Picture({ botId, design: { picture } }: { botId: string; design: DesignSummary }) {
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);
  if (!picture || missing === picture.file) return null;
  return (
    <img
      ref={(image) => { if (image?.complete && image.naturalWidth) setLoaded(true); }}
      src={designPicturePath(botId, picture.file)}
      width={picture.w}
      height={picture.h}
      alt=""
      loading="lazy"
      draggable={false}
      onLoad={() => setLoaded(true)}
      onError={() => setMissing(picture.file)}
      className={cn("size-full object-contain p-2 transition-opacity duration-200", !loaded && "opacity-0")}
    />
  );
}
