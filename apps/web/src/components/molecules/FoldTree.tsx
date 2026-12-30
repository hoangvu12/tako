import { useState, type ReactNode } from "react";
import { AnimatePresence, motion, type Transition } from "motion/react";
import { ChevronDown } from "@/icons";
import { TextButton } from "@/components/atoms/TextButton";
import { cn } from "@/lib/cn";
import { FOLD_PAGE, foldRows, pathTo, runningIds, type FoldButtonRow, type FoldNode, type FoldRow } from "@/lib/fold-tree";
import { t } from "@/lib/i18n";

const STEP = 24;
const TRUNK = 16;
const BEND_REACH = 12;
const BEND_RADIUS = 6;
const BRANCH_LINE = "pointer-events-none absolute border-ink/[0.14]";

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
  const bend = row.kind === "node" && row.depth > 0;
  return <>
    {row.continuingLevels.map((level) => <span key={level} aria-hidden="true" className={cn(BRANCH_LINE, "inset-y-0 border-s")} style={{ insetInlineStart: trunkOf(level) }} />)}
    {bend && <span aria-hidden="true" className={cn(BRANCH_LINE, "top-0 h-1/2 border-b border-s")} style={{ insetInlineStart: trunkOf(row.depth), width: BEND_REACH, borderEndStartRadius: BEND_RADIUS }} />}
    {bend && !row.lastOfLevel && <span aria-hidden="true" className={cn(BRANCH_LINE, "bottom-0 border-s")} style={{ insetInlineStart: trunkOf(row.depth), top: `calc(50% - ${BEND_RADIUS}px)` }} />}
  </>;
}

function FoldButtons({ row, onShow, onHide }: { row: FoldButtonRow; onShow(count: number): void; onHide(): void }) {
  const word = (text: string, up: boolean) => (
    <span className="inline-flex items-center gap-1">
      {text}
      <ChevronDown size={10} aria-hidden="true" className={cn("shrink-0", up && "rotate-180")} />
    </span>
  );
  if (!row.shown) {
    return <TextButton size="small" data-fold-show={row.level} aria-expanded="false" onClick={() => onShow(FOLD_PAGE)} className="-mx-1.5">{word(t("fold.show", { count: row.finished }), false)}</TextButton>;
  }
  return <>
    {row.nextPageSize > 0 && <TextButton size="small" data-fold-more={row.level} onClick={() => onShow(row.shown + FOLD_PAGE)} className="-mx-1.5">{word(t("fold.more", { count: row.nextPageSize }), false)}</TextButton>}
    {row.canHide && <TextButton size="small" data-fold-hide={row.level} aria-expanded="true" onClick={onHide} className="-mx-1.5">{word(t("fold.hide"), true)}</TextButton>}
  </>;
}

export function FoldTree<N extends FoldNode<N>>({ roots, level, depth = 0, nameInsetPx, label, openId, played, children }: {
  roots: readonly N[];
  level: string;
  depth?: number;
  nameInsetPx: number;
  label: string;
  openId?: string;
  played?: RowMotion;
  children: (node: N, branch: TreeBranch | undefined) => ReactNode;
}) {
  const [branches, setBranches] = useState(NO_BRANCHES);
  const [shown, setShown] = useState(NONE_SHOWN);
  const [held, setHeld] = useState(NONE_HELD);
  const [pointerInside, setPointerInside] = useState(false);
  const running = runningIds(roots).join("\n");
  const [runningBefore, setRunningBefore] = useState(running);
  const [openBefore, setOpenBefore] = useState(openId);
  const heldWithoutPointer = (ids: Iterable<string>) => {
    const path = pathTo(roots, openId);
    return new Set([...ids].filter((id) => path.has(id)));
  };
  if (openBefore !== openId) {
    setOpenBefore(openId);
    if (!pointerInside) setHeld(NONE_HELD);
  }
  if (runningBefore !== running) {
    setRunningBefore(running);
    const still = new Set(running.split("\n"));
    const ended = runningBefore.split("\n").filter((id) => id && !still.has(id));
    if (ended.length) setHeld(new Set([...held, ...(pointerInside ? ended : heldWithoutPointer(ended))]));
  }

  const rows = foldRows(roots, level, { openedByHand: branches, finishedShownByLevel: shown, endedInPlace: held }, depth);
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
    : <div data-tree-fold={row.level} className="relative flex min-h-[30px] items-center justify-between pe-2.5 touch:min-h-11" style={{ paddingInlineStart: row.depth * STEP + nameInsetPx }}>
        <BranchLines row={row} />
        <FoldButtons row={row} onShow={(count) => show(row.level, count)} onHide={() => hide(row.level)} />
      </div>;

  return (
    <div role="group" data-fold-tree={level} aria-label={label} className="relative flex flex-col"
      onPointerEnter={() => setPointerInside(true)} onPointerLeave={() => { setPointerInside(false); setHeld(heldWithoutPointer(held)); }}>
      {played
        ? <AnimatePresence initial={false} mode="popLayout">
            {rows.map((row) => (
              <motion.div key={row.key} initial={{ opacity: 0, y: played.travel(-4) }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: played.leave }} transition={played.row}>
                {content(row)}
              </motion.div>
            ))}
          </AnimatePresence>
        : rows.map((row) => <div key={row.key}>{content(row)}</div>)}
    </div>
  );
}
