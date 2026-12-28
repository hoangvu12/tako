import type { ReactNode } from "react";
import { Card } from "./ListRows";

export function FieldCard({ label, footnote, children }: { label: string; footnote?: ReactNode; children: ReactNode }) {
  return <Card label={label} footnote={footnote}><div className="px-2 py-1">{children}</div></Card>;
}

