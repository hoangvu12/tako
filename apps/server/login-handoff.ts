// The ask and the answer travel only over Electron's private utility-process port, which no page,
// bot, browser or other local process can reach (a plain Node server has no such port, so this never answers there).
// Nothing here is an HTTP answer, a log line or a chat message, and nothing is kept.
import type { LoginBots } from "../../packages/shared/logins.ts";
import { parseConnectorHandoff, type ConnectorHandoffWhat } from "./connector-sync.ts";
import { parseSettingsHandoff, type SettingsHandoffWhat } from "./settings-sync.ts";
import type { LoginStore } from "./login-store.ts";
import { ONE_PASSWORD_MALFORMED, ONE_PASSWORD_REFUSED } from "./onepassword.ts";
import type { TotpKey } from "./totp.ts";
import type { HandedVaultSecret } from "./vault-copy.ts";

export const LOGIN_HANDOFF_REQUEST = "duskbot:login-handoff";
export const LOGIN_HANDOFF_RESULT = "duskbot:login-handoff-result";

export type LoginHandoffWhat = { kind: "1password" } | { kind: "login"; id: string };
export type ConnectionHandoffWhat =
  | { kind: "vault" }
  /** Connector sync (connector-sync.ts): a sign-in lent, a server's definition, a sign-in taken or let go of. */
  | ConnectorHandoffWhat
  /** Settings sync (settings-sync.ts): the values of the person's settings, keys with them. */
  | SettingsHandoffWhat;
export type ConnectionHandoffAnswer =
  | { ok: true; connector: Record<string, unknown> }
  | { ok: true; settings: Record<string, unknown> }
  | { ok: true; vault: { secrets: HandedVaultSecret[] } }
  | { ok: false; error: string };

/** A saved login as the Cloud's own POST /api/logins takes it: one sign-in address, the 2FA key as an otpauth:// address. */
export interface HandedLogin {
  site: string;
  exactHost: boolean;
  username: string;
  password: string;
  totp: string | null;
  bots: LoginBots;
}

export type LoginHandoffAnswer =
  | { ok: true; onePassword: { token: string; grants: Record<string, LoginBots> } }
  | { ok: true; login: HandedLogin }
  | { ok: false; error: string };
export type LoginHandoffResult = { type: typeof LOGIN_HANDOFF_RESULT; requestId: string } & (LoginHandoffAnswer | ConnectionHandoffAnswer);

const REQUEST_ID = /^[\w-]{8,64}$/u;
const LOGIN_ID = /^[\w-]{1,128}$/u;

export function totpAddress(key: TotpKey): string {
  const query = new URLSearchParams({ secret: key.secret, algorithm: key.algorithm, digits: String(key.digits), period: String(key.period) });
  return `otpauth://totp/Takodachi?${query}`;
}

type Ask = LoginHandoffWhat | ConnectionHandoffWhat;

function parse(raw: unknown): { requestId: string; what: Ask } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const message = raw as Record<string, unknown>;
  if (message.type !== LOGIN_HANDOFF_REQUEST || typeof message.requestId !== "string" || !REQUEST_ID.test(message.requestId)) return null;
  const what = message.what as Record<string, unknown> | null;
  if (what?.kind === "1password") return { requestId: message.requestId, what: { kind: "1password" } };
  if (what?.kind === "vault") return { requestId: message.requestId, what: { kind: "vault" } };
  if (what?.kind === "login" && typeof what.id === "string" && LOGIN_ID.test(what.id)) return { requestId: message.requestId, what: { kind: "login", id: what.id } };
  const connector = parseConnectorHandoff(what);
  if (connector) return { requestId: message.requestId, what: connector };
  const settings = parseSettingsHandoff(what);
  if (settings) return { requestId: message.requestId, what: settings };
  return null;
}

type HandoffStore = Pick<LoginStore, "changes" | "get" | "onePasswordToken" | "onePasswordGrants">;
/** This computer's own 1Password problem, from its last read of the vaults (OnePasswordLogins.status().error). */
type OnePasswordProblem = () => string | undefined;

export const ONE_PASSWORD_DEAD_HERE = "1Password did not accept this computer's token, so it did not move. Connect 1Password again in Settings → Vault with a new service account token, and it moves by itself.";

export function answerLoginHandoff(store: HandoffStore, what: LoginHandoffWhat, onePasswordProblem: OnePasswordProblem = () => undefined): LoginHandoffAnswer {
  if (what.kind === "1password") {
    const token = store.onePasswordToken();
    if (!token) return { ok: false, error: "1Password is not connected on this computer." };
    const problem = onePasswordProblem();
    if (problem === ONE_PASSWORD_REFUSED || problem === ONE_PASSWORD_MALFORMED) return { ok: false, error: ONE_PASSWORD_DEAD_HERE };
    return { ok: true, onePassword: { token, grants: store.onePasswordGrants() } };
  }
  const login = store.get(what.id);
  if (!login) return { ok: false, error: "This login is no longer saved on this computer." };
  return { ok: true, login: { site: login.hosts[0] ?? login.site, exactHost: login.exactHost, username: login.username, password: login.password,
    totp: login.totp ? totpAddress(login.totp) : null, bots: login.bots } };
}

/** True when the message was a handoff ask, answered or refused; anything else is left for the next handler. A
 * connection's ask is answered by `connections`, once its answer is ready. */
export function receiveLoginHandoff(raw: unknown, store: HandoffStore, post: (message: LoginHandoffResult) => boolean, onePasswordProblem?: OnePasswordProblem,
  connections?: (what: ConnectionHandoffWhat) => Promise<ConnectionHandoffAnswer>): boolean {
  if ((raw as { type?: unknown } | null)?.type !== LOGIN_HANDOFF_REQUEST) return false;
  const ask = parse(raw);
  if (!ask) return true;
  const { requestId, what } = ask;
  if (what.kind === "connector" || what.kind === "settings" || what.kind === "vault") {
    const refused: ConnectionHandoffAnswer = { ok: false, error: "This connection could not be read on this computer." };
    const answer = connections ? connections(what).catch((): ConnectionHandoffAnswer => refused) : Promise.resolve(refused);
    void answer.then((answered) => post({ type: LOGIN_HANDOFF_RESULT, requestId, ...answered }));
    return true;
  }
  post({ type: LOGIN_HANDOFF_RESULT, requestId, ...answerLoginHandoff(store, what, onePasswordProblem) });
  return true;
}
