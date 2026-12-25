import { useCallback, useEffect, useState } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useDeviceApi, useOtherDevice } from "@/lib/other-device";
import type { EmailAccountView, EmailStatus } from "../../../../../packages/shared/email";

const GMAIL_ADDRESS = /@(gmail|googlemail)\.com$/i;
const remembered = new Map<string, EmailStatus>();

export interface Mailboxes {
  status: EmailStatus | null;
  failed: boolean;
  reload: () => Promise<void>;
  show: (status: EmailStatus) => void;
}

export const gmailBoxes = (accounts: readonly EmailAccountView[]): EmailAccountView[] => accounts.filter(({ address }) => GMAIL_ADDRESS.test(address));

export function useMailboxes(): Mailboxes {
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const request = useDeviceApi();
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
  return { status, failed, reload, show };
}
