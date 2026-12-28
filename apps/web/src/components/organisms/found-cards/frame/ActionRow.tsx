import type { ReactNode } from "react";

export function ActionRow({ children }: { children: ReactNode }) {
  return <span className="flex justify-end px-4 pb-4 pt-3.5 touch:pt-1.5">{children}</span>;
}
