import { useContext, useLayoutEffect, useReducer, useRef } from "react";
import { useStore, type AppState } from "./store";
import { liveStoreOf, StoreRefContext } from "./store-ref-context";

export function useStorePart<Part>(partOf: (state: AppState) => Part, isSame: (before: Part, after: Part) => boolean = Object.is): Part {
  const live = liveStoreOf(useContext(StoreRefContext)), { state } = useStore();
  const asked = partOf(live ? live.shown() : state);
  const drawn = useRef<{ part: Part; partOf: typeof partOf; isSame: typeof isSame } | null>(null);
  const part = drawn.current && isSame(drawn.current.part, asked) ? drawn.current.part : asked;
  const [, drawAgain] = useReducer((count: number) => count + 1, 0);
  useLayoutEffect(() => { drawn.current = { part, partOf, isSame }; });
  useLayoutEffect(() => {
    if (!live) return;
    const follow = (state: AppState) => {
      const last = drawn.current!;
      if (!last.isSame(last.part, last.partOf(state))) drawAgain();
    };
    follow(live.shown());
    return live.onChange(follow);
  }, [live]);
  return part;
}

export const haveSameItems = <Item>(before: readonly Item[], after: readonly Item[]): boolean =>
  before.length === after.length && before.every((item, at) => item === after[at]);
