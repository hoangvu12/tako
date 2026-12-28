import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { sendSealed } from "@/lib/sealed-send";
import { emailSealTarget, type EmailAccountView, type EmailConnectAnswer, type EmailServerFields, type EmailStatus } from "../../../../../packages/shared/email";
import { snapshotArrays } from "../api";
import { sendTo } from "./changes";
import { useHome } from "./home";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useAskedDevice, useRead } from "./use-read";

const CHANGED = "mailboxes";
const OF_ONE_DEVICE: Read<EmailStatus> = {
  path: "/api/email",
  due: { on: [CHANGED] },
  answer: (body) => snapshotArrays(body as EmailStatus, "accounts"),
};
const SHARED_THROUGH_HOME: Read<EmailStatus> = { ...OF_ONE_DEVICE, alwaysOfThisServer: true };
const ACCOUNTS = `${OF_ONE_DEVICE.path}/accounts`;

const GMAIL_ADDRESS = /@(gmail|googlemail)\.com$/i;
export const gmailBoxes = (accounts: readonly EmailAccountView[]): EmailAccountView[] => accounts.filter(({ address }) => GMAIL_ADDRESS.test(address));

export interface Mailboxes {
  status: EmailStatus | null;
  failed: boolean;
  askAgain(): Promise<void>;
  connect(mailbox: EmailServerFields & { address: string }, password: string): Promise<EmailConnectAnswer>;
  disconnect(address: string): Promise<void>;
}

export function useMailboxes(): Mailboxes {
  const isShared = useHome() !== null;
  const { value, failed, askAgain } = useRead(isShared ? SHARED_THROUGH_HOME : OF_ONE_DEVICE);
  const asked = useAskedDevice(), answers = useKeptAnswers();
  const device = isShared ? THIS_DEVICE : asked;
  return {
    status: value, failed, askAgain,
    connect: async (mailbox, password) => {
      const answer = await sendSealed("email.connect", emailSealTarget(mailbox), { password },
        (sealed) => sendTo<EmailConnectAnswer>(device, { path: ACCOUNTS, method: "POST", body: { ...mailbox, sealed } }), apiOf(device));
      if (answer.ok) await makeDueOn(answers, CHANGED);
      return answer;
    },
    disconnect: async (address) => {
      await sendTo(device, { path: `${ACCOUNTS}/${encodeURIComponent(address)}`, method: "DELETE" });
      await makeDueOn(answers, CHANGED);
    },
  };
}
