import { createContext, type Dispatch } from "react";
import type { Action, AppState, Store } from "./store";

export interface StoreRef {
  dispatch: Dispatch<Action>;
  state(): AppState;
}

export interface LiveStore extends StoreRef, Omit<Store, "state"> {
  shown(): AppState;
  onChange(listener: (next: AppState) => void): () => void;
}

export const liveStoreOf = (ref: StoreRef | LiveStore | null): LiveStore | null => ref && "onChange" in ref ? ref : null;

export const StoreRefContext = createContext<StoreRef | LiveStore | null>(null);
