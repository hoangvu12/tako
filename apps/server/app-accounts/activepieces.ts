import { z } from "zod";

import { AppConnectError } from "./connect-error.ts";
import type { AppSignInAccess } from "./store.ts";

const SERVICE = "https://secrets.activepieces.com";
export const REDIRECT_URL = `${SERVICE}/redirect`;
const EDITION = "ce";
const ANSWER_WITHIN_MS = 15_000;
const TRY_AGAIN_LATER = new Set(["temporarily_unavailable", "server_error", "slow_down"]);

const replySchema = z.record(z.string(), z.unknown());
type Reply = z.infer<typeof replySchema>;
type SignInApp = Pick<AppSignInAccess, "package" | "clientId" | "tokenUrl" | "authorizationMethod">;

export class SignInRefused extends Error {
  readonly code: string;

  constructor(code: string) {
    super("the sign-in was refused");
    this.code = code;
  }
}

export interface SignInService {
  clientId(packageName: string): Promise<string>;
  claim(app: SignInApp, code: string, codeVerifier: string | undefined): Promise<Reply>;
  renew(app: SignInApp, refreshToken: string): Promise<Reply>;
}

export function activepiecesSignIns(fetchImpl: typeof fetch): SignInService {
  async function ask(path: string, body?: Record<string, unknown>): Promise<Reply> {
    let status = 0;
    let reply: unknown = null;
    try {
      const response = await fetchImpl(`${SERVICE}${path}`, {
        ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
      });
      status = response.status;
      reply = await response.json();
    } catch {
      reply = null;
    }
    const fields = replySchema.safeParse(reply).data;
    const refusal = typeof fields?.error === "string" ? fields.error : "";
    if (fields && !refusal && status >= 200 && status < 300) return fields;
    if (refusal && status < 500 && status !== 429 && !TRY_AGAIN_LATER.has(refusal)) throw new SignInRefused(refusal.slice(0, 100));
    throw new AppConnectError("The sign-in service didn't answer. Try again in a moment.", 502);
  }

  const about = (app: SignInApp) => ({ pieceName: app.package, clientId: app.clientId, tokenUrl: app.tokenUrl, authorizationMethod: app.authorizationMethod, edition: EDITION });

  return {
    async clientId(packageName) {
      const listed = z.object({ clientId: z.string().min(1) }).safeParse((await ask(`/apps?edition=${EDITION}`))[packageName]);
      if (!listed.success) throw new AppConnectError("Signing in to this app isn't available right now.", 502);
      return listed.data.clientId;
    },
    claim: (app, code, codeVerifier) => ask("/claim", { ...about(app), code, codeVerifier }),
    renew: (app, refreshToken) => ask("/refresh", { ...about(app), refreshToken }),
  };
}
