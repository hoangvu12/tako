import { useContext } from "react";
import { useSheetPushDepth, BAR_RANK } from "../chrome";
import { useNavLeaving } from "../NavStack";
import { useSheetBar } from "./sheet-bar";
import { SheetHeader, useScrolledUnderBar, BarEdge, SheetBody } from "./sheet-parts";
import { type SheetProps, SheetStack } from "./sheet-props";

export function StackPage({ title, label, children, back, onClose, trailing, actions, bodyClassName, flush = false }: SheetProps) {
  const pushed = useContext(SheetStack) !== null;
  const pushDepth = useSheetPushDepth();
  const leaving = useNavLeaving();
  const { scrolled, onScrollCapture } = useScrolledUnderBar();
  const rank = pushDepth > 0
    ? BAR_RANK.sheetPushed + pushDepth * 0.01
    : pushed
      ? BAR_RANK.sheetPushed
      : BAR_RANK.sheetPage;
  const systemBar = useSheetBar(rank, flush || leaving ? null : "bar", { title, back, actions, onClose }, false);
  return (
    <section
      aria-label={label ?? (typeof title === "string" ? title : undefined)}
      className="relative flex h-full flex-col bg-(--m-sheet-page)"
      onScrollCapture={onScrollCapture}
    >
      {!flush && systemBar && <BarEdge scrolled={scrolled} />}
      {!flush && !systemBar && <SheetHeader title={title} back={back} onClose={onClose} trailing={trailing} className="pt-[22px]" />}
      <SheetBody underBar={!flush && systemBar} className={bodyClassName}>{children}</SheetBody>
    </section>
  );
}
