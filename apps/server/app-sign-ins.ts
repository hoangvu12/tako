const APP_SLUG = /^[a-z0-9][a-z0-9_-]{0,79}$/;
export function appSlug(input: unknown): string | null {
  return typeof input === "string" && APP_SLUG.test(input.toLowerCase()) ? input.toLowerCase() : null;
}

export const APP_SIGN_IN_LASTS_MS = 15 * 60_000;

export function createAppSignIns(now: () => number = Date.now) {
  const open = new Map<string, number>();
  return {
    /** a sign-in page went out for this app */
    started(slug: string) {
      open.set(slug.toLowerCase(), now() + APP_SIGN_IN_LASTS_MS);
    },
    /** apps that are connected now: their sign-in is over. True when one of them was still open. */
    settled(connected: Iterable<string>): boolean {
      let landed = false;
      for (const slug of connected) if (open.delete(slug.toLowerCase())) landed = true;
      return landed;
    },
    holdsUpdates(): boolean {
      const at = now();
      for (const [id, until] of open) if (until <= at) open.delete(id);
      return open.size > 0;
    },
  };
}

export type AppSignIns = ReturnType<typeof createAppSignIns>;
