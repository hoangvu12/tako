import { createContext, useContext } from "react";

export const PushDepthContext = createContext(0);

export function useSheetPushDepth(): number {
  return useContext(PushDepthContext);
}

export const sheetsUp = { count: 0, system: false };
