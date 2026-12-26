export const APP_SIGN_IN_LASTS_MS = 15 * 60_000;

export function createAppSignIns(now: () => number = Date.now) {
  const open = new Map<string, number>();
  return {
    started(slug: string) {
      open.set(slug.toLowerCase(), now() + APP_SIGN_IN_LASTS_MS);
    },
    settled(connected: Iterable<string>) {
      for (const slug of connected) open.delete(slug.toLowerCase());
    },
    holdsUpdates(): boolean {
      const at = now();
      for (const [id, until] of open) if (until <= at) open.delete(id);
      return open.size > 0;
    },
  };
}

export type AppSignIns = ReturnType<typeof createAppSignIns>;
