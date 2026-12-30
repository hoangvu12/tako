import { z } from "zod";

import { AppConnectError } from "./connect-error.ts";
import type { AppSignInAccess } from "./store.ts";

const SERVICE = "https://secrets.activepieces.com";
export const REDIRECT_URL = `${SERVICE}/redirect`;
const EDITION = "ce";
const ANSWER_WITHIN_MS = 15_000;
const TRY_AGAIN_LATER = new Set([
  "temporarily_unavailable", "server_error", "slow_down",
  "ratelimited", "internal_error", "fatal_error", "service_unavailable", "request_timeout",
]);

const replySchema = z.record(z.string(), z.unknown());
type Reply = z.infer<typeof replySchema>;
const accessSchema = z.object({ access_token: z.string().min(1) });
const errorSchema = z.object({ error: z.string().min(1) });
type SignInApp = Pick<AppSignInAccess, "package" | "clientId" | "tokenUrl" | "authorizationMethod">;

export class SignInRefused extends Error {
  readonly code: string;

  constructor(code: string) {
    super("the sign-in was refused");
    this.code = code;
  }
}

export interface SignInService {
  clientId(packageNames: readonly string[]): Promise<string>;
  claim(app: SignInApp, code: string, codeVerifier: string | undefined): Promise<Reply>;
  renew(app: SignInApp, refreshToken: string): Promise<Reply>;
}

const serviceIsAway = () => new AppConnectError("The sign-in service didn't answer. Try again in a moment.", 502);

/** Some providers refuse with status 200, and the service passes their own answer on in `data`. */
const refusalIn = (reply: Reply | undefined): string | undefined =>
  (errorSchema.safeParse(reply).data ?? errorSchema.safeParse(reply?.data).data)?.error;

export function activepiecesSignIns(fetchImpl: typeof fetch): SignInService {
  async function ask(path: string, body?: Record<string, unknown>): Promise<{ status: number; ok: boolean; reply: Reply | undefined }> {
    try {
      const response = await fetchImpl(`${process.env.TAKO_APP_SIGN_IN_SERVICE ?? SERVICE}${path}`, {
        ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
      });
      return { status: response.status, ok: response.ok, reply: replySchema.safeParse(await response.json()).data };
    } catch {
      throw serviceIsAway();
    }
  }

  async function tokens(path: string, body: Record<string, unknown>): Promise<Reply> {
    const { status, ok, reply } = await ask(path, body);
    if (ok && reply && accessSchema.safeParse(reply).success) return reply;
    const refusal = refusalIn(reply);
    if (refusal && status < 500 && status !== 429 && !TRY_AGAIN_LATER.has(refusal)) throw new SignInRefused(refusal.slice(0, 100));
    throw serviceIsAway();
  }

  const about = (app: SignInApp) => ({ pieceName: app.package, clientId: app.clientId, tokenUrl: app.tokenUrl, authorizationMethod: app.authorizationMethod, edition: EDITION });

  return {
    async clientId(packageNames) {
      const { ok, reply } = await ask(`/apps?edition=${EDITION}`);
      if (!ok || !reply) throw serviceIsAway();
      const listed = packageNames.map((name) => z.object({ clientId: z.string().min(1) }).safeParse(reply[name]).data?.clientId);
      const [first] = listed;
      if (!first) throw new AppConnectError("Signing in to this app isn't available right now.", 502);
      if (listed.some((clientId) => clientId !== first)) throw new AppConnectError("These apps can't share a sign-in right now. Connect them one by one.", 502);
      return first;
    },
    claim: (app, code, codeVerifier) => tokens("/claim", { ...about(app), code, codeVerifier }),
    renew: (app, refreshToken) => tokens("/refresh", { ...about(app), refreshToken }),
  };
}
