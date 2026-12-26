import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { Card } from "../../ListRows";
import { textAreaCls } from "../../ui/GrokDialog";

export function FieldCard({ label, footnote, children }: { label: string; footnote?: ReactNode; children: ReactNode }) {
  return <Card label={label} footnote={footnote}><div className="px-2 py-1">{children}</div></Card>;
}

export const sheetAreaCls = cn(textAreaCls, "border-0 bg-transparent px-0 py-1 font-mono text-[12px] focus:border-0!");
