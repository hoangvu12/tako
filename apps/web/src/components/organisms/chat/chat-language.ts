import { createContext, use } from "react";

export const ChatLanguageContext = createContext("");

export function useRedrawInANewLanguage(): void {
  use(ChatLanguageContext);
}
