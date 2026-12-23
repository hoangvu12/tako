import { useState, type ReactNode } from "react";
import { AnimatePresence, motion, type Transition } from "motion/react";
import { ChevronDown } from "../icons";
import { cn } from "@/lib/cn";
import { FOLD_PAGE, foldRows, runningIds, type FoldButtonRow, type FoldNode, type FoldRow } from "@/lib/fold-tree";
import { t } from "@/lib/i18n";

const STEP = 24;
const TRUNK = 16;
const ELBOW_REACH = 12;
const BRANCH_LINE = "pointer-events-none absolute border-edge";
const FOLD_BUTTON = "-mx-1.5 flex h-6 items-center gap-1 rounded-md px-1.5 text-[12px] leading-4 text-ink-secondary outline-none hover:bg-ink/[0.06] hover:text-ink focus-visible:ring-2 focus-visible:ring-focus touch:h-9";

const NO_BRANCHES: ReadonlyMap<string, boolean> = new Map();
const NONE_SHOWN: ReadonlyMap<string, number> = new Map();
const NONE_HELD: ReadonlySet<string> = new Set();

export interface TreeBranch {
  count: number;
  open: boolean;
  toggle(): void;
}

export interface RowMotion {
  travel(distance: number): number;
  row: Transition;
  leave: Transition;
}

const trunkOf = (level: number) => TRUNK + (level - 1) * STEP;

function BranchLines({ row }: { row: FoldRow<unknown> }) {
  const elbow = row.kind === "node" && row.depth > 0;
  return <>
    {row.through.map((level) => <span key={level} aria-hidden="true" className={cn(BRANCH_LINE, "inset-y-0 border-s-[0.5px]")} style={{ insetInlineStart: trunkOf(level) }} />)}
    {elbow && <span aria-hidden="true" className={cn(BRANCH_LINE, "top-0 h-1/2 rounded-es-md border-b-[0.5px] border-s-[0.5px]")} style={{ insetInlineStart: trunkOf(row.depth), width: ELBOW_REACH }} />}
    {elbow && !row.lastOfLevel && <span aria-hidden="true" className={cn(BRANCH_LINE, "bottom-0 top-1/2 border-s-[0.5px]")} style={{ insetInlineStart: trunkOf(row.depth) }} />}
  </>;
}

function FoldButtons({ row, onShow, onHide }: { row: FoldButtonRow; onShow(count: number): void; onHide(): void }) {
  const word = (text: string, up: boolean) => <>
    {text}
    <ChevronDown size={10} aria-hidden="true" className={cn("shrink-0", up && "rotate-180")} />
  </>;
  if (!row.shown) {
    return <button type="button" data-fold-show={row.level} aria-expanded="false" onClick={() => onShow(FOLD_PAGE)} className={FOLD_BUTTON}>{word(t("fold.show", { count: row.finished }), false)}</button>;
  }
  return <>
    {row.more > 0 && <button type="button" data-fold-more={row.level} onClick={() => onShow(row.shown + FOLD_PAGE)} className={FOLD_BUTTON}>{word(t("fold.more", { count: row.more }), false)}</button>}
    {row.canHide && <button type="button" data-fold-hide={row.level} aria-expanded="true" onClick={onHide} className={FOLD_BUTTON}>{word(t("fold.hide"), true)}</button>}
  </>;
}

/** A tree that shows what is going and folds the rest: the Conversations list, the menu under the header and the strip
 * above the message box all draw their rows through it. */
export function FoldTree<N extends FoldNode<N>>({ roots, level, depth = 0, namesAt, label, played, children }: {
  roots: readonly N[];
  level: string;
  depth?: number;
  /** Where a row's name starts, in px from the row's own edge; the fold buttons stand in line with it. */
  namesAt: number;
  label: string;
  played?: RowMotion;
  children: (node: N, branch: TreeBranch | undefined) => ReactNode;
}) {
  const [branches, setBranches] = useState(NO_BRANCHES);
  const [shown, setShown] = useState(NONE_SHOWN);
  const [held, setHeld] = useState(NONE_HELD);
  const [pointerInside, setPointerInside] = useState(false);
  const running = runningIds(roots).join("\n");
  const [runningBefore, setRunningBefore] = useState(running);
  if (runningBefore !== running) {
    setRunningBefore(running);
    const still = new Set(running.split("\n"));
    const ended = runningBefore.split("\n").filter((id) => id && !still.has(id));
    if (pointerInside && ended.length) setHeld(new Set([...held, ...ended]));
  }

  const rows = foldRows(roots, level, { branches, shown, held }, depth);
  if (!rows.length) return null;

  const show = (levelId: string, count: number) => setShown((before) => new Map(before).set(levelId, count));
  const hide = (levelId: string) => setShown((before) => {
    const next = new Map(before);
    next.delete(levelId);
    return next;
  });
  const content = (row: FoldRow<N>) => row.kind === "node"
    ? <div data-tree-row={row.node.id} data-depth={row.depth} className="relative" style={{ paddingInlineStart: row.depth * STEP }}>
        <BranchLines row={row} />
        {children(row.node, row.branch && { ...row.branch, toggle: () => setBranches((before) => new Map(before).set(row.node.id, !row.branch!.open)) })}
      </div>
    : <div data-tree-fold={row.level} className="relative flex min-h-[30px] items-center justify-between pe-2.5 touch:min-h-11" style={{ paddingInlineStart: row.depth * STEP + namesAt }}>
        <BranchLines row={row} />
        <FoldButtons row={row} onShow={(count) => show(row.level, count)} onHide={() => hide(row.level)} />
      </div>;

  return (
    <div role="group" data-fold-tree={level} aria-label={label} className="relative flex flex-col"
      onPointerEnter={() => setPointerInside(true)} onPointerLeave={() => { setPointerInside(false); setHeld(NONE_HELD); }}>
      {played
        ? <AnimatePresence initial={false} mode="popLayout">
            {rows.map((row) => (
              <motion.div key={row.key} layout="position" initial={{ opacity: 0, y: played.travel(-4) }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: played.leave }} transition={played.row}>
                {content(row)}
              </motion.div>
            ))}
          </AnimatePresence>
        : rows.map((row) => <div key={row.key}>{content(row)}</div>)}
    </div>
  );
}
