import type { EmailStatus } from "../../../../../packages/shared/email";
import { snapshotArrays } from "../api";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const MAILBOXES: Read<EmailStatus> = {
  path: "/api/email",
  due: { on: ["mailboxes"] },
  answer: (body) => snapshotArrays(body as EmailStatus, "accounts"),
};

export const useMailboxStatus = (): Shown<EmailStatus> => useRead(MAILBOXES);
