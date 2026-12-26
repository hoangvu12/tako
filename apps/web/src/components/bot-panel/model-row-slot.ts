import { createContext, type ComponentType } from "react";
import type { Bot } from "@/state/store";

export const ModelRowSlot = createContext<ComponentType<{ bot: Bot }> | null>(null);
