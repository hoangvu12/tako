import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const PLACE = {
  fields: "px-2.5 drawer:px-4 drawer:text-body",
  words: "px-2.5 drawer:px-1 drawer:text-body",
  row: "px-(--row-x,8px) pb-1.5",
  inline: "",
};

export function Problem({ at = "fields", id, className, children }: { at?: keyof typeof PLACE; id?: string; className?: string; children: ReactNode }) {
  return children ? <p id={id} role="alert" className={cn("m-0 text-small text-danger", PLACE[at], className)}>{children}</p> : null;
}
