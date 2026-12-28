import { signInWaits } from "../../../packages/shared/sign-in-request.ts";
import type { Message } from "../store.ts";

export function setupIsOwed({ kind, connector, secret, signIn }: Message): boolean {
  if (kind === "connector") return Boolean(connector && connector.status !== "connected" && !connector.dismissed && !connector.resumed);
  if (kind === "signin") return Boolean(signIn && signInWaits(signIn));
  return Boolean(secret && !secret.provided && !secret.dismissed && !secret.superseded && !secret.resumed);
}

export function fromBackgroundWork({ automation }: Message): boolean {
  return automation?.trigger === "post" || automation?.trigger === "thread" || automation?.trigger === "teammate";
}
