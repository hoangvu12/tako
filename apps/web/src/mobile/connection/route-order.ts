import type { MobileTransport } from "../../../../../packages/shared/mobile-link";
import type { PhoneTransport } from "../transport/transport";

export const routeKey = (route: MobileTransport | PhoneTransport): string => "url" in route ? route.url : route.origin;

export function routeOrder(routes: readonly MobileTransport[], last?: string | null): MobileTransport[] {
  const known = last ? routes.find((route) => routeKey(route) === last) : undefined;
  return known ? [known, ...routes.filter((route) => route !== known)] : [...routes];
}

export const COMPANION_HEAD_START_MS = 300;
export const HTTPS_HEAD_START_MS = 1_000;
export const RACED_COMPANION_TRY_MS = 8_000;
export const ROUTE_TRY_MS = 15_000;

export function routeTryMs(route: MobileTransport): number {
  return route.kind === "companion" ? RACED_COMPANION_TRY_MS : ROUTE_TRY_MS;
}

export function routeHeadStart(route: MobileTransport): number {
  return route.kind === "companion" ? COMPANION_HEAD_START_MS : HTTPS_HEAD_START_MS;
}

export type RouteOutcome<T> = { kind: "ok"; value: T } | { kind: "failed" } | { kind: "final" };

export function raceRoutes<R, T>(routes: readonly R[], options: {
  headStart: (route: R) => number;
  attempt: (route: R, signal: AbortSignal) => Promise<RouteOutcome<T>>;
  discard?: (value: T) => void;
  signal: AbortSignal;
}): Promise<{ won: T } | { outcomes: Array<RouteOutcome<T>> }> {
  const outcomes: Array<RouteOutcome<T>> = [];
  const stop = new AbortController();
  const signal = AbortSignal.any([options.signal, stop.signal]);
  return new Promise((resolve, reject) => {
    let started = 0, settled = 0, done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      done = true;
      clearTimeout(timer);
      options.signal.removeEventListener("abort", aborted);
      stop.abort();
    };
    function aborted() { finish(); reject(options.signal.reason); }
    const startNext = () => {
      clearTimeout(timer);
      if (done || started >= routes.length) return;
      const index = started++;
      const route = routes[index];
      if (started < routes.length) timer = setTimeout(startNext, options.headStart(route));
      void options.attempt(route, signal).catch((): RouteOutcome<T> => ({ kind: "failed" })).then((outcome) => {
        outcomes[index] = outcome;
        settled += 1;
        if (done) { if (outcome.kind === "ok") options.discard?.(outcome.value); return; }
        if (outcome.kind === "ok") { finish(); resolve({ won: outcome.value }); return; }
        if (outcome.kind === "final" || settled === routes.length) { finish(); resolve({ outcomes }); return; }
        if (index === started - 1) startNext();
      });
    };
    if (options.signal.aborted) { aborted(); return; }
    options.signal.addEventListener("abort", aborted, { once: true });
    if (!routes.length) { finish(); resolve({ outcomes }); return; }
    startNext();
  });
}
