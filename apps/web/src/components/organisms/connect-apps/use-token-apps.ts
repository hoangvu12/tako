import { useCallback, useEffect, useRef, useState } from "react";

import { openExternalLink } from "@/lib/app-links";
import type { DeviceStart, TokenAccountView, TokenAppId, TokenAppsStatus } from "../../../../../../packages/shared/app-tokens";
import { friendlyError } from "@/lib/plain-error";
import { useTokenAppSends, useTokenAppsStatus } from "@/state/server-data/token-apps";

export interface DeviceFlow {
  app: TokenAppId;
  start: DeviceStart;
  state: "waiting" | "failed";
  message?: string;
  arriving?: string;
}

export interface TokenApps {
  status: TokenAppsStatus | null;
  failed: boolean;
  askAgain: () => Promise<void>;
  accounts: (app: string) => TokenAccountView[];
  /** `replaces`: the refused account this one takes over, keeping its server so every bot keeps its access. */
  connect: (app: TokenAppId, fields: Record<string, string>, replaces?: string) => Promise<string | null>;
  remove: (id: string) => Promise<void>;
  device: DeviceFlow | null;
  startDevice: (app: TokenAppId, replaces?: string) => Promise<string | null>;
  stopDevice: () => void;
}

const message = (cause: unknown) => (friendlyError(cause));

/** Apps connected with the person's own token or a device code: what is connected, and connecting one. */
export function useTokenApps(): TokenApps {
  const { value: status, failed, whyFailed, askAgain } = useTokenAppsStatus();
  const sends = useTokenAppSends();
  const [device, setDevice] = useState<DeviceFlow | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const signIn = useRef(0);
  const endSignIn = useCallback(() => { signIn.current += 1; clearTimeout(timer.current); }, []);
  useEffect(() => endSignIn, [endSignIn]);
  const stopDevice = useCallback(() => { endSignIn(); setDevice(null); }, [endSignIn]);

  const accounts = useCallback((app: string) => (status?.accounts ?? []).filter((account) => account.app === app), [status]);
  const hasArrived = device?.arriving !== undefined && accounts(device.app).some((account) => account.id === device.arriving);
  useEffect(() => { if (hasArrived) stopDevice(); }, [hasArrived, stopDevice]);
  const notListed = device?.state === "failed" && device.arriving && whyFailed ? message(whyFailed) : undefined;

  const connect = (app: TokenAppId, fields: Record<string, string>, replaces?: string) => sends.connect(app, fields, replaces).then(() => null, message);

  const startDevice = async (app: TokenAppId, replaces?: string) => {
    endSignIn();
    const mine = signIn.current;
    let start: DeviceStart;
    try {
      start = await sends.startCode(app, replaces);
    } catch (cause) {
      return mine === signIn.current ? message(cause) : null;
    }
    if (mine !== signIn.current) return null;
    setDevice({ app, start, state: "waiting" });
    // a browser sign-in has no code to read first: its page opens right away
    if (!start.userCode) void openExternalLink(start.verificationUrl);
    const deadline = Date.now() + start.expiresIn * 1000;
    let arriving: string | undefined;
    const fail = (why?: string) => setDevice({ app, start, state: "failed", message: why, arriving });
    const poll = async () => {
      if (arriving) await askAgain();
      else {
        const answer = await sends.checkCode(start.handle).catch(() => null);
        if (mine !== signIn.current) return;
        if (answer?.status === "failed") { fail(answer.message); return; }
        if (answer?.status === "connected") {
          arriving = answer.account.id;
          setDevice({ app, start, state: "waiting", arriving });
          await askAgain();
        }
      }
      if (mine !== signIn.current) return;
      if (Date.now() > deadline) { fail(); return; }
      timer.current = setTimeout(() => void poll(), start.interval * 1000);
    };
    timer.current = setTimeout(() => void poll(), start.interval * 1000);
    return null;
  };

  return { status, failed, askAgain, accounts, connect, remove: sends.remove, device: device && notListed ? { ...device, message: notListed } : device, startDevice, stopDevice };
}
