import { useMemo } from "react";
import { t } from "@/lib/i18n";
import { addPointedChip, pointedChips, removePointedChips, usePointedChips, type PointedChip } from "@/lib/pointed-chips";
import { numbersOf, pointedLabel } from "../../../../../../packages/shared/app-frame/point";
import type { Design } from "../../../../../../packages/shared/design/design";
import { isDesignPick, pickOf, type DesignInView, type DesignPick } from "../../../../../../packages/shared/design/pick";

type PickChip = DesignPick & { id: string; number: number };

const isPickIn = (designId: string) => (chip: PointedChip): chip is PickChip => isDesignPick(chip) && chip.designId === designId;
const isWholeScreen = ({ node, screen }: DesignPick) => node === screen.id;

export interface NumberedPick { node: string; number: number | null }

export function usePicks(threadId: string, designId: string): readonly NumberedPick[] {
  const chips = usePointedChips(threadId);
  return useMemo(() => {
    const isPick = isPickIn(designId), numbers = numbersOf(chips);
    return chips.flatMap((chip, index) => (isPick(chip) ? [{ node: chip.node, number: numbers[index]! }] : []));
  }, [chips, designId]);
}

let openCanvas: { threadId: string; inView(): DesignInView | undefined } | null = null;

export function showCanvasOf(threadId: string, inView: () => DesignInView | undefined): () => void {
  const shown = openCanvas = { threadId, inView };
  return () => { if (openCanvas === shown) openCanvas = null; };
}

export const canvasInView = (threadId: string): DesignInView | undefined => (openCanvas?.threadId === threadId ? openCanvas.inView() : undefined);

export const unpickAll = (threadId: string, designId: string): void => removePointedChips(threadId, isPickIn(designId));

export function pick(threadId: string, design: Design, node: string): void {
  addPointedChip(threadId, pickOf(design, node)!, isPickIn(design.id));
}

export function togglePick(threadId: string, design: Design, node: string): void {
  const isPick = isPickIn(design.id);
  if (pointedChips(threadId).some((chip) => isPick(chip) && chip.node === node)) return removePointedChips(threadId, (chip) => isPick(chip) && chip.node === node);
  const next = pickOf(design, node)!;
  addPointedChip(threadId, next, (chip) => isPick(chip) && chip.node === next.screen.id);
}

export function stepBack(threadId: string, designId: string): boolean {
  const picks = pointedChips(threadId).filter(isPickIn(designId)), last = picks.at(-1);
  if (!last) return false;
  if (picks.length > 1 || isWholeScreen(last)) removePointedChips(threadId, (chip) => chip.id === last.id);
  else addPointedChip(threadId, { ...last, node: last.screen.id, type: "frame", name: last.screen.name, text: "" }, (chip) => chip.id === last.id);
  return true;
}

export function pickLabel(pick: DesignPick): { what: string; where: string } {
  const what = pick.name || pointedLabel(pick) || t(isWholeScreen(pick) ? "design.pick.screen" : "design.pick.part");
  return { what, where: isWholeScreen(pick) ? "" : pick.screen.name };
}

export function pickInWords(pick: DesignPick): string {
  const { what, where } = pickLabel(pick);
  return where ? t("design.pick.partOfScreen", { part: what, screen: where }) : what;
}
