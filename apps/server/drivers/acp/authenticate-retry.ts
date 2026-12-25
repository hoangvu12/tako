export interface AuthenticateRetryPolicy {
  displayName: string;
  loginNote: string;
  authFailure: "fail" | "fail-request" | "continue";
  authenticateRetry?(error: unknown): "momentary" | "unconfirmed" | undefined;
  authenticateRetryDelaysMs?: readonly number[];
  momentaryAuthNote?: string;
}

export async function authenticateWithRetry(
  policy: AuthenticateRetryPolicy,
  attempt: () => Promise<unknown>,
  stillRunning: () => void,
): Promise<boolean> {
  const delays = policy.authenticateRetryDelaysMs ?? [];
  for (let tries = 0; ; tries++) {
    try {
      await attempt();
      return true;
    } catch (error) {
      const kind = policy.authenticateRetry?.(error);
      if (kind && tries < delays.length) {
        await new Promise((resolveWait) => setTimeout(resolveWait, delays[tries]));
        stillRunning();
        continue;
      }
      if (policy.authFailure === "continue") return false;
      console.warn(`${policy.displayName}: sign-in check failed (${kind ?? "refused"}): ${error instanceof Error ? error.message : String(error)}`);
      throw new Error(kind === "momentary" && policy.momentaryAuthNote ? policy.momentaryAuthNote : policy.loginNote);
    }
  }
}
