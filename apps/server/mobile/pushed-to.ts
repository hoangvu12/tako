import { createHash } from "node:crypto";

export type PushRegistrationDigest = string;

export interface NotifyPhonesOptions { adminOnly?: boolean; relayedPushedTo?: readonly PushRegistrationDigest[] }

export const pushDigest = (registration: { service: string; token: string }): PushRegistrationDigest =>
  createHash("sha256").update(`${registration.service}:${registration.token}`).digest("hex");

let pushedTo: ((adminOnly: boolean) => PushRegistrationDigest[]) | null = null;

export function reportPushedTo(list: (adminOnly: boolean) => PushRegistrationDigest[]): void {
  pushedTo = list;
}

export function pushedFrame(options: { adminOnly?: boolean } = {}): { pushedTo?: PushRegistrationDigest[] } {
  const digests = pushedTo?.(options.adminOnly === true) ?? [];
  return digests.length ? { pushedTo: digests } : {};
}
