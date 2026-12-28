import { useState } from "react";

export function useSameWhile<Value>(next: Value, isSame: (kept: Value, next: Value) => boolean): Value {
  const [kept, setKept] = useState(next);
  if (Object.is(kept, next) || isSame(kept, next)) return kept;
  setKept(next);
  return next;
}
