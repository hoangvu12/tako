import { friendlyError } from "@/lib/plain-error";
import { INSTALL_POLL_MS, type ConnectDeps, type FailReason, type InstallProgress } from "./connect-stages";

export const droppedRequest = (cause: unknown): boolean =>
  cause instanceof TypeError || (cause instanceof DOMException && cause.name === "TimeoutError") || (cause as { status?: unknown } | null)?.status === 0;

export class StageEnded extends Error {
  constructor(readonly reason: FailReason, readonly detail: string | null = null, readonly waking = false) { super(reason); }
}

export const wakingError = (cause: unknown): boolean => {
  const error = cause as { status?: number; body?: { error?: unknown } } | null;
  return error?.status === 503 && (error.body?.error === "waking" || error.body?.error === "asleep");
};

export const signInIsOver = (cause: unknown): boolean => [401, 403, 404, 410].includes((cause as { status?: number }).status ?? 0);

export const messageOf = (cause: unknown): string | null => (cause instanceof Error && cause.message ? friendlyError(cause) : null);

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason ?? new Error("aborted"));
    const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
    const stop = () => { clearTimeout(timer); reject(signal.reason ?? new Error("aborted")); };
    signal.addEventListener("abort", stop, { once: true });
  });
}

export async function watchInstall(api: ConnectDeps["api"], path: string, signal: AbortSignal, report: (progress: InstallProgress) => void): Promise<void> {
  while (!signal.aborted) {
    await sleep(INSTALL_POLL_MS, signal).catch(() => {});
    if (signal.aborted) return;
    try {
      const answer = await api<{ progress?: InstallProgress | null }>(path, { signal });
      if (signal.aborted) return;
      if (answer?.progress) report(answer.progress);
    } catch (cause) {
      if ((cause as { status?: number })?.status === 404 || (cause as { status?: number })?.status === 405) return;
    }
  }
}
