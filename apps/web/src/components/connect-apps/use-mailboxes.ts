import { useCallback, useEffect, useState } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useDeviceApi, useOtherDevice } from "@/lib/other-device";
import { useHome } from "@/state/server-data/home";
import { api } from "@/state/store";
import type { EmailAccountView, EmailStatus } from "../../../../../packages/shared/email";

const GMAIL_ADDRESS = /@(gmail|googlemail)\.com$/i;
const remembered = new Map<string, EmailStatus>();

export interface Mailboxes {
  status: EmailStatus | null;
  failed: boolean;
  request: typeof api;
  reload: () => Promise<void>;
  show: (status: EmailStatus) => void;
}

export const gmailBoxes = (accounts: readonly EmailAccountView[]): EmailAccountView[] => accounts.filter(({ address }) => GMAIL_ADDRESS.test(address));

export function useMailboxes(): Mailboxes {
  const sharedByAllDevices = useHome() !== null;
  const otherDevice = useOtherDevice()?.id, askOtherDevice = useDeviceApi();
  const device = sharedByAllDevices ? THIS_DEVICE : otherDevice ?? THIS_DEVICE;
  const request = sharedByAllDevices ? api : askOtherDevice;
  const [status, setStatus] = useState<EmailStatus | null>(() => remembered.get(device) ?? null);
  const [failed, setFailed] = useState(false);
  const show = useCallback((next: EmailStatus) => {
    remembered.set(device, next);
    setStatus(next);
    setFailed(false);
  }, [device]);
  const reload = useCallback(() => request<EmailStatus>("/api/email").then(show, () => setFailed(true)), [request, show]);
  useEffect(() => { void reload(); }, [reload]);
  useRereadOn(["mailboxes"], () => void reload());
  return { status, failed, request, reload, show };
}
