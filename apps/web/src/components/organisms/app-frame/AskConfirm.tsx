import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

import type { Bot } from "@/state/store";
import { askConfirm, ConfirmDialog, type ConfirmRequest } from "@/components/molecules/ConfirmDialog";

export type Ask = (request: ConfirmRequest) => Promise<boolean>;

const AskInScreen = createContext<Ask | null>(null);

export const useAskOnBotDevice = (): Ask => useContext(AskInScreen) ?? askConfirm;

type Owner = Pick<Bot, "id" | "device" | "deviceOffline">;

export function useAskDialog(of: Owner | undefined): [ask: Ask, dialog: ReactNode] {
  const [asked, setAsked] = useState<{ request: ConfirmRequest; settle: (confirmed: boolean) => void; open: boolean } | null>(null);
  const ask = useCallback<Ask>((request) => new Promise((settle) => setAsked({ request, settle, open: true })), []);
  useEffect(() => () => setAsked(null), [of?.id]);
  useEffect(() => () => asked?.settle(false), [asked]);
  const answer = (confirmed: boolean) => {
    asked?.settle(confirmed);
    setAsked(asked && { ...asked, open: false });
  };
  return [ask, asked && <ConfirmDialog {...asked.request} offWithDeviceOf={of} open={asked.open} onCancel={() => answer(false)} onConfirm={() => answer(true)} onClosed={() => setAsked(null)} />];
}

export function AsksOnDevice({ of, children }: { of: Owner; children: ReactNode }) {
  const [ask, dialog] = useAskDialog(of);
  return (
    <AskInScreen value={ask}>
      {children}
      {dialog}
    </AskInScreen>
  );
}
