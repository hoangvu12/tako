import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const PLACE = {
  fields: "px-2.5 drawer:px-(--field-x,16px) in-[.tako-mobile]:px-(--field-x,16px)",
  words: "px-2.5 drawer:px-1 in-[.tako-mobile]:px-1",
  row: "px-(--row-x,8px) pb-1.5",
  inline: "",
  sentence: "",
};

export function Problem({ at = "fields", id, className, children }: { at?: keyof typeof PLACE; id?: string; className?: string; children: ReactNode }) {
  if (!children) return null;
  const Line = at === "sentence" ? "span" : "p";
  return <Line id={id} role="alert" className={cn("m-0 text-small text-danger drawer:text-body in-[.tako-mobile]:text-body", PLACE[at], className)}>{children}</Line>;
}
