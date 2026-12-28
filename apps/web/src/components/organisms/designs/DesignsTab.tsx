import { memo, useCallback, useState, type MouseEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useElapsed } from "@/lib/app-loading";
import { cn } from "@/lib/cn";
import { leaveCaretInComposer } from "@/lib/composer-focus";
import { t } from "@/lib/i18n";
import { DURATION, EASE_OUT, SPRING } from "@/lib/motion-presets";
import { friendlyError } from "@/lib/plain-error";
import { useDesigns } from "@/state/server-data/designs";
import { useStore, type Bot } from "@/state/store";
import type { DesignSummary } from "../../../../../../packages/shared/design/design";
import { Ellipsis, Pencil, Trash2 } from "@/icons";
import { buttonCls, Card, NoteRow, PanelEmpty } from "@/components/molecules/rows";
import { ELEVATED_FLOAT, ELEVATED_HOVER } from "@/components/atoms/elevated";
import { kindOf } from "@/components/organisms/right-side/tab-kinds";
import { Menu, MenuTrigger } from "@/components/molecules/Menu";
import { threadUpdatedLabel, useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";
import { useMotionReduced } from "@/components/molecules/SheetMotion";
import { CardPicture } from "./CardPicture";
import { DeleteDesign, RenameDesign } from "./design-dialogs";
import { whyUnread } from "./why-unread";

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(130px,calc(50%-6px)),1fr))] gap-x-3 gap-y-4";
const TILE = "relative block aspect-[7/5] w-full overflow-hidden rounded-xl";
const FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0, transition: { duration: DURATION.fast } },
  transition: { duration: DURATION.base, ease: EASE_OUT, layout: SPRING.layout },
};

export function DesignsTab({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const { value: designs, failed, whyFailed, askAgain } = useDesigns(bot.id);
  const [renaming, setRenaming] = useState<DesignSummary | null>(null);
  const [deleting, setDeleting] = useState<DesignSummary | null>(null);
  const open = useCallback(({ id, name, revision }: DesignSummary, event: MouseEvent<HTMLElement>) => {
    dispatch({ type: "openTab", tab: { kind: "design", botId: bot.id, designId: id, name, look: { revision, screens: [], takesFocus: event.detail === 0 } } });
  }, [bot.id, dispatch]);
  const shows = designs ? (designs.length ? "designs" : "empty") : failed ? "failed" : "reading";
  const why = shows === "failed" && whyUnread(bot, friendlyError(whyFailed, ""));

  return (
    <div className="relative">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div key={shows} data-designs={shows} {...FADE}>
          {shows === "reading" && <Reading />}
          {shows === "failed" && (
            <Card>
              <NoteRow tone="danger">{t("design.list.failed")}</NoteRow>
              {why && <NoteRow data-selectable="">{why}</NoteRow>}
              <button type="button" onClick={() => void askAgain()} className={cn(buttonCls, "mx-2 mb-1 self-start")}>{t("common.tryAgain")}</button>
            </Card>
          )}
          {shows === "empty" && <PanelEmpty data-panel-empty="designs" tako={{ look: "glasses" }} title={t("design.list.empty")}>{t("design.list.emptyHint", { name: bot.name })}</PanelEmpty>}
          {designs && designs.length > 0 && (
            <Designs botId={bot.id} designs={designs} onOpen={open} onRename={setRenaming} onDelete={setDeleting} />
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

const Designs = memo(function Designs({ designs, ...rest }: { botId: string; designs: DesignSummary[] } & Actions) {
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

const Tile = memo(function Tile({ botId, design, when, onOpen, onRename, onDelete }: { botId: string; design: DesignSummary; when: string } & Actions) {
  return (
    <>
      <button
        type="button"
        onPointerEnter={() => void kindOf({ kind: "design", botId, designId: design.id, name: design.name }).Draw.preload().catch(() => undefined)}
        onMouseDown={leaveCaretInComposer}
        onClick={(event) => onOpen(design, event)}
        className="group/open flex w-full cursor-pointer flex-col text-start focus-visible:outline-none"
      >
        <span className={cn(TILE, "bg-canvas transition-colors duration-[120ms] group-hover:bg-[color-mix(in_srgb,var(--color-canvas),var(--color-ink)_10%)] group-focus-visible/open:ring-2 group-focus-visible/open:ring-focus")}>
          {design.picture && <CardPicture botId={botId} picture={design.picture} loading="lazy" className="p-2" />}
        </span>
        <span dir="auto" data-tip-clipped={design.name} className="mt-2 max-w-full truncate px-0.5 text-[14px] font-medium leading-5 text-ink">{design.name}</span>
        <span className="max-w-full truncate px-0.5 text-[13px] leading-[18px] text-ink-secondary">{when}</span>
      </button>
      <div className="absolute end-1.5 top-1.5 opacity-0 transition-opacity duration-[120ms] focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100 touch:opacity-100">
        <Menu
          label={t("design.list.menu", { name: design.name })}
          rows={[
            { key: "rename", label: t("design.list.rename"), icon: <Pencil size={16} />, onSelect: () => onRename(design) },
            { key: "delete", label: t("common.delete"), icon: <Trash2 size={16} />, startsGroup: true, danger: true, onSelect: () => onDelete(design) },
          ]}
        >
          <MenuTrigger
            aria-label={t("design.list.menu", { name: design.name })}
            className={cn("flex size-7 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus touch:size-9", ELEVATED_FLOAT, ELEVATED_HOVER)}
          >
            <Ellipsis size={14} aria-hidden="true" />
          </MenuTrigger>
        </Menu>
      </div>
    </>
  );
});
