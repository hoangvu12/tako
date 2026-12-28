import { createContext, useContext, useMemo, type ReactNode } from "react";
import { apiOf } from "@/lib/device-api";
import { api } from "@/state/store";

export const BotEditorContext = createContext<{
  request: typeof api;
  draft?: boolean;
}>({ request: api });

export function useBotEditor() { return useContext(BotEditorContext); }

export function BotEditorOn({ deviceId, children }: { deviceId: string | undefined; children: ReactNode }) {
  const editor = useBotEditor();
  const there = useMemo(() => (deviceId ? { ...editor, request: apiOf(deviceId) } : editor), [deviceId, editor]);
  return <BotEditorContext value={there}>{children}</BotEditorContext>;
}
