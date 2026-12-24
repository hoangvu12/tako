import { useCallback, useEffect, useState } from "react";

import { api } from "@/state/store";
import type { EmailAccountView, EmailStatus } from "../../../../../packages/shared/email";

const GMAIL_ADDRESS = /@(gmail|googlemail)\.com$/i;
let remembered: EmailStatus | null = null;

export interface Mailboxes {
  status: EmailStatus | null;
  failed: boolean;
  reload: () => Promise<void>;
  show: (status: EmailStatus) => void;
}

export const gmailBoxes = (accounts: readonly EmailAccountView[]): EmailAccountView[] => accounts.filter(({ address }) => GMAIL_ADDRESS.test(address));

/** The mailboxes connected to Tako's own Email, which are Gmail's too when they are Gmail addresses. */
export function useMailboxes(): Mailboxes {
  const [status, setStatus] = useState<EmailStatus | null>(() => remembered);
  const [failed, setFailed] = useState(false);
  const show = useCallback((next: EmailStatus) => {
    remembered = next;
    setStatus(next);
    setFailed(false);
  }, []);
  const reload = useCallback(() => api<EmailStatus>("/api/email").then(show, () => setFailed(true)), [show]);
  useEffect(() => { void reload(); }, [reload]);
  return { status, failed, reload, show };
}
