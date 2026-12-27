import { t } from "@/lib/i18n";
import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { sendSealed } from "@/lib/sealed-send";
import { loginSealTarget, normalizeLoginHost } from "../../../../../packages/shared/login-host";
import type { LoginBots, LoginSummary, OnePasswordStatus } from "../../../../../packages/shared/logins";
import type { SealedCardSecret } from "../../../../../packages/shared/saved-secrets";
import type { ComputerHelpRef } from "../../../../../packages/shared/wire";
import { snapshotArrays } from "../api";
import { sendTo } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useRemovals, type Removals } from "./removals";
import { useAskedDevice, useRead, type Shown } from "./use-read";

export interface LoginFieldsInput {
  username: string;
  password: string;
  totp: string;
}
interface Logins {
  logins: LoginSummary[];
  onePassword: OnePasswordStatus;
}

const ONE_PASSWORD_AND_A_HOME_ON_ANOTHER_DEVICE_SEND_NO_EVENT_MS = 60_000;
const LOGINS: Read<Logins> = {
  path: "/api/logins",
  due: { on: ["logins"], afterMs: ONE_PASSWORD_AND_A_HOME_ON_ANOTHER_DEVICE_SEND_NO_EVENT_MS },
  answer: (body) => {
    const { logins, onePassword } = snapshotArrays(body as Logins, "logins");
    return { logins, onePassword: onePassword ?? { connected: false } };
  },
};
const ONE_PASSWORD = `${LOGINS.path}/1password`;

export const useLogins = (isWanted = true): Shown<Logins> => useRead(isWanted ? LOGINS : null);
export const useLoginRemovals = (): Removals => useRemovals(LOGINS, "logins", t("mobile.vault.deleteError"),
  (kept, id) => ({ ...kept, logins: kept.logins.filter((login) => login.id !== id) }));

const secretsOf = (password: string | undefined, totp: string | undefined): Record<string, string> =>
  ({ ...(password ? { password } : {}), ...(totp?.trim() ? { totp } : {}) });
const sealedOnly = (sealed: SealedCardSecret | null) => (sealed ? { sealed } : {});

function useLoginSends() {
  const device = useAskedDevice(), answers = useKeptAnswers();
  return {
    device,
    andShow: async (sending: Promise<unknown>) => {
      await sending;
      await makeDueOn(answers, "logins");
    },
  };
}

export interface LoginChange {
  password: string;
  totp: string;
  removeTotp: boolean;
  bots: LoginBots;
  exactHost?: boolean;
}
export interface LoginSaves {
  add(site: string, fields: LoginFieldsInput, bots: LoginBots, exactHost: boolean): Promise<void>;
  change(id: string, change: LoginChange): Promise<void>;
}

export function useLoginSaves(): LoginSaves {
  const { device, andShow } = useLoginSends();
  return {
    add: (site, { username, password, totp }, bots, exactHost) => andShow(sendSealed(
      "login.create", loginSealTarget(normalizeLoginHost(site) ?? site.trim(), username), secretsOf(password, totp),
      (sealed) => sendTo(device, { path: LOGINS.path, method: "POST", body: { site, username, ...sealedOnly(sealed), bots, ...(exactHost ? { exactHost } : {}) } }),
      apiOf(device),
    )),
    change: (id, { password, totp, removeTotp, bots, exactHost }) => andShow(sendSealed(
      "login.update", [id], secretsOf(password, removeTotp ? undefined : totp),
      (sealed) => sendTo(device, { path: `${LOGINS.path}/${encodeURIComponent(id)}`, method: "PATCH", body: { ...sealedOnly(sealed), ...(removeTotp ? { totp: null } : {}), bots, exactHost } }),
      apiOf(device),
    )),
  };
}

export interface OnePasswordSaves {
  /** The server checks the token reaches 1Password before keeping it, and never sends it back. */
  connect(token: string): Promise<void>;
  refresh(): Promise<void>;
  disconnect(): Promise<void>;
  grant(vaultId: string, bots: LoginBots): Promise<void>;
}

export function useOnePasswordSaves(): OnePasswordSaves {
  const { device, andShow } = useLoginSends();
  return {
    connect: (token) => andShow(sendSealed("onepassword.connect", [], { token: token.trim() },
      (sealed) => sendTo(device, { path: ONE_PASSWORD, method: "POST", body: sealed ? { sealed } : { token } }), apiOf(device))),
    refresh: () => andShow(sendTo(device, { path: `${ONE_PASSWORD}/refresh`, method: "POST", body: {} })),
    disconnect: () => andShow(sendTo(device, { path: ONE_PASSWORD, method: "DELETE" })),
    grant: (vaultId, bots) => andShow(sendTo(device, { path: `${ONE_PASSWORD}/vaults/${encodeURIComponent(vaultId)}`, method: "PATCH", body: { bots } })),
  };
}

type SignInCard = Pick<ComputerHelpRef, "botId" | "threadId" | "messageId">;
interface SaveTarget {
  site: string;
  signInHost?: string;
}

const ASKED_ON_EVERY_OPENING_MS = 0;
const cardPath = ({ botId, messageId }: SignInCard) => `/api/bots/${encodeURIComponent(botId)}/sign-in-cards/${encodeURIComponent(messageId)}/save-login`;
const saveTargetOf = (card: SignInCard): Read<SaveTarget> => ({
  path: `${cardPath(card)}?threadId=${encodeURIComponent(card.threadId)}`,
  due: { afterMs: ASKED_ON_EVERY_OPENING_MS },
  answer: (body) => body as SaveTarget,
  neverRemembered: true,
});

export const useSaveTarget = (card: SignInCard | null): Shown<SaveTarget> => useRead(card && saveTargetOf(card));

export function useSaveLoginFromCard(card: SignInCard): (fields: LoginFieldsInput, signInHost: string | undefined) => Promise<void> {
  const { device, andShow } = useLoginSends();
  return ({ username, password, totp }, signInHost) => andShow(sendSealed(
    "login.card", [card.botId, card.threadId, card.messageId], secretsOf(password, totp),
    (sealed) => sendTo(THIS_DEVICE, { path: cardPath(card), method: "POST", body: { threadId: card.threadId, username, ...sealedOnly(sealed), ...(signInHost ? { signInHost } : {}) } }),
    apiOf(device),
  ));
}
