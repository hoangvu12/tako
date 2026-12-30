import { SheetHeader, SheetBody } from "./sheet-parts";
import type { SheetProps } from "./sheet-props";

export function StackPage({ title, label, children, back, onClose, trailing, bodyClassName, flush = false }: SheetProps) {
  return (
    <section
      aria-label={label ?? (typeof title === "string" ? title : undefined)}
      className="relative flex h-full flex-col bg-(--m-sheet-page)"
    >
      {!flush && <SheetHeader title={title} back={back} onClose={onClose} trailing={trailing} className="pt-[22px]" />}
      <SheetBody className={bodyClassName}>{children}</SheetBody>
    </section>
  );
}
