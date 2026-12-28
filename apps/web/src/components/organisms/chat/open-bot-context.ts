import { createContext, use } from "react";
import type { Bot } from "@/state/store";

export const OpenBotContext = createContext<Bot | null>(null);

export function useOpenBot(): Bot {
  const bot = use(OpenBotContext);
  if (!bot) throw new Error("the open bot outside its chat");
  return bot;
}
