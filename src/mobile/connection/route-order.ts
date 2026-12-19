import type { MobileTransport } from "../../../shared/mobile-link";
import type { PhoneTransport } from "../transport/transport";

/** what a phone remembers a route that worked by: its address */
export const routeKey = (route: MobileTransport | PhoneTransport): string => "url" in route ? route.url : route.origin;

/** The order a phone tries a workspace's routes: as given, with `last` (the `routeKey` of the route that worked last
 * time) tried before all the others. */
export function routeOrder(routes: readonly MobileTransport[], last?: string | null): MobileTransport[] {
  const known = last ? routes.find((route) => routeKey(route) === last) : undefined;
  return known ? [known, ...routes.filter((route) => route !== known)] : [...routes];
}

export const COMPANION_HEAD_START_MS = 300;
export const HTTPS_HEAD_START_MS = 1_000;
/** a companion raced beside the others can wait for a slow Wi-Fi this long without holding anything up */
export const RACED_COMPANION_TRY_MS = 8_000;
export const ROUTE_TRY_MS = 15_000;

/** how long one route of a connect walk may take to answer */
export function routeTryMs(route: MobileTransport): number {
  return route.kind === "companion" ? RACED_COMPANION_TRY_MS : ROUTE_TRY_MS;
}

/** how long a route has the walk to itself before the next one is tried beside it */
export function routeHeadStart(route: MobileTransport): number {
  return route.kind === "companion" ? COMPANION_HEAD_START_MS : HTTPS_HEAD_START_MS;
}

/** `final`: this route's answer settles the walk with no route, whatever the others would say */
export type RouteOutcome<T> = { kind: "ok"; value: T } | { kind: "failed" } | { kind: "final" };

/** Tries routes in order, each one starting once the one before it failed or had its head start, and settles on the
 * first that works: the rest are aborted, and `discard` gets any that worked too late. With none working (or one
 * `final`) it gives what each route said, in the routes' order. */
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
