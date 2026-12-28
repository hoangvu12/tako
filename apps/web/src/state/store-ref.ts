import { use, useContext } from "react";
import { StoreContext, useStore as failOutsideAnyStore, type Store } from "./store";
import { StoreRefContext, type StoreRef } from "./store-ref-context";

const scopedRef = ({ dispatch, state }: Pick<Store, "dispatch" | "state">): StoreRef => ({ dispatch, state: () => state });

export function useStoreRef(): StoreRef {
  return useOptionalStoreRef() ?? scopedRef(failOutsideAnyStore());
}

export function useOptionalStoreRef(): StoreRef | null {
  const ref = useContext(StoreRefContext);
  if (ref) return ref;
  const scoped = use(StoreContext);
  return scoped && scopedRef(scoped);
}
