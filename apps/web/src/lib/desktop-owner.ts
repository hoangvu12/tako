import { readSessionState, type SessionState } from "./session";

type OwnerBridge = { ownerResync?: () => Promise<boolean> } | undefined;

const RETRY_DELAYS_MS = [0, 600, 1500, 3000];
const STARTING_POLL_MS = 1_000;
const STARTING_LIMIT_MS = 90_000;

export async function recoverDesktopOwner(
  bridge: OwnerBridge,
  read: () => Promise<SessionState> = () => readSessionState(),
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<SessionState | "pair" | "refused"> {
  if (!bridge?.ownerResync) return "pair";
  let tries = 0;
  let starting = 0;
  while (tries < RETRY_DELAYS_MS.length) {
    await wait(RETRY_DELAYS_MS[tries]!);
    const sent = await bridge.ownerResync().catch(() => null);
    if (sent === null) return "pair";
    if (sent === false && starting < STARTING_LIMIT_MS) {
      starting += STARTING_POLL_MS;
      await wait(STARTING_POLL_MS);
      continue;
    }
    tries++;
    const session = await read();
    if (session.kind !== "unauthenticated") return session;
  }
  return "refused";
}
