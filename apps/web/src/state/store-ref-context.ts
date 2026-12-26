import { createContext, type Dispatch } from "react";
import type { Action, AppState } from "./store";

export interface StoreRef {
  dispatch: Dispatch<Action>;
  state(): AppState;
}

export const StoreRefContext = createContext<StoreRef | null>(null);
