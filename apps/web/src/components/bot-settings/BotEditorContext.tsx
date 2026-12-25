import { createContext, useContext } from "react";
import { api } from "@/state/store";

export const BotEditorContext = createContext<{
  request: typeof api;
}>({ request: api });

export function useBotEditor() { return useContext(BotEditorContext); }
