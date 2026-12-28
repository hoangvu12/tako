export const PAIRING_PRESENCE_REASON = "show a code that links a phone";

type PresenceBridge = {
  requireUserPresence?: (reason: string) => Promise<boolean>;
};

function currentBridge(): PresenceBridge | undefined {
  return typeof window === "undefined" ? undefined : (window.takoDesktop as PresenceBridge | undefined);
}

/** Security: a check that errors answers false. Outside the desktop app there is no OS check to ask for, so it answers true. */
export async function requireUserPresence(
  reason: string = PAIRING_PRESENCE_REASON,
  bridge: PresenceBridge | undefined = currentBridge(),
): Promise<boolean> {
  if (!bridge) return true;
  try {
    return (await bridge.requireUserPresence?.(reason)) === true;
  } catch {
    return false;
  }
}
