import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

import type { Bot, Group } from "@/state/store";
import { askConfirm, ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";

export type Ask = (request: ConfirmRequest) => Promise<boolean>;

const AskOnDevice = createContext<Ask | null>(null);

export const useAskOnBotDevice = (): Ask => useContext(AskOnDevice) ?? askConfirm;

export function AsksOnDevice({ of, children }: { of: Pick<Bot | Group, "device" | "deviceOffline">; children: ReactNode }) {
  const [asked, setAsked] = useState<{ request: ConfirmRequest; settle: (confirmed: boolean) => void; open: boolean } | null>(null);
  const ask = useCallback<Ask>((request) => new Promise((settle) => setAsked({ request, settle, open: true })), []);
  const deviceId = of.device?.id;
  useEffect(() => () => setAsked(null), [deviceId]);
  useEffect(() => () => asked?.settle(false), [asked]);
  const answer = (confirmed: boolean) => {
    asked?.settle(confirmed);
    setAsked(asked && { ...asked, open: false });
  };
  return (
    <AskOnDevice value={deviceId ? ask : null}>
      {children}
      {asked && <ConfirmDialog {...asked.request} offWithDeviceOf={of} open={asked.open} onCancel={() => answer(false)} onConfirm={() => answer(true)} onClosed={() => setAsked(null)} />}
    </AskOnDevice>
  );
}
