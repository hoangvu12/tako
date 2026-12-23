import type { ReactNode } from "react";

/** A button's label with room for every word it can show, so a change of word moves nothing beside it. */
export function SteadyLabel({ words, children }: { words: readonly string[]; children: ReactNode }) {
  return (
    <span className="grid min-w-0 justify-items-center">
      {words.map((word) => <span key={word} aria-hidden="true" data-word={word} className="invisible col-start-1 row-start-1 h-0 before:content-[attr(data-word)]" />)}
      <span className="col-start-1 row-start-1 inline-flex min-w-0 items-center gap-1">{children}</span>
    </span>
  );
}
