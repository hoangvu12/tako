import { use, useContext } from "react";
import { StoreContext, type Store } from "./store";
import { StoreRefContext, type StoreRef } from "./store-ref-context";

const scopedRef = ({ dispatch, state }: Pick<Store, "dispatch" | "state">): StoreRef => ({ dispatch, state: () => state });

/** Inside a scoped store (a bot editor's) this is that store's, followed like useStore(). Throws outside any store. */
export function useStoreRef(): StoreRef {
  const ref = useOptionalStoreRef();
  if (!ref) throw new Error("useStoreRef outside provider");
  return ref;
}

/** The same for what may be drawn outside any store: null there. */
export function useOptionalStoreRef(): StoreRef | null {
  const ref = useContext(StoreRefContext);
  if (ref) return ref;
  const scoped = use(StoreContext);
  return scoped && scopedRef(scoped);
}
