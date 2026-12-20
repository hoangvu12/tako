import { describe, expect, it } from "vite-plus/test";

import type { MobileTransport } from "../../../../../packages/shared/mobile-link";
import {
  COMPANION_HEAD_START_MS, HTTPS_HEAD_START_MS, raceRoutes, RACED_COMPANION_TRY_MS, routeHeadStart, routeKey, routeOrder, routeTryMs, ROUTE_TRY_MS, type RouteOutcome,
} from "./route-order";

const lan: MobileTransport = { kind: "companion", url: "http://192.168.1.20:8810", net: "lan", priority: 200 };
const tailnet: MobileTransport = { kind: "companion", url: "http://mac.tail.ts.net:8810", net: "tailnet", priority: 100 };
const https: MobileTransport = { kind: "https", url: "https://box.example.com" };

describe("route order", () => {
  it("keeps the order the place gave", () => {
    expect(routeOrder([https, tailnet, lan])).toEqual([https, tailnet, lan]);
    expect(routeOrder([lan, tailnet])).toEqual([lan, tailnet]);
  });
});

describe("the route that worked last", () => {
  it("goes first with nothing ahead of it, and the rest keep their order behind it", () => {
    expect(routeOrder([https, tailnet, lan], routeKey(lan))).toEqual([lan, https, tailnet]);
    expect(routeOrder([https, tailnet, lan], routeKey(https))).toEqual([https, tailnet, lan]);
    expect(routeOrder([https, lan], "https://gone.example.com")).toEqual([https, lan]);
  });
});

describe("racing routes", () => {
  const hang = (signal: AbortSignal) => new Promise<RouteOutcome<string>>((resolve) => signal.addEventListener("abort", () => resolve({ kind: "failed" })));

  it("a route that never answers holds the next one up only for its head start", async () => {
    const aborted: string[] = [];
    const started = Date.now();
    const result = await raceRoutes(["dead secure access", "dead tailnet", "wi-fi"], {
      headStart: () => 20, signal: new AbortController().signal,
      attempt: (route, signal) => {
        signal.addEventListener("abort", () => aborted.push(route));
        return route === "wi-fi" ? Promise.resolve({ kind: "ok", value: route }) : hang(signal);
      },
    });
    expect(result).toEqual({ won: "wi-fi" });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(aborted.sort()).toEqual(["dead secure access", "dead tailnet", "wi-fi"]);
  });

  it("a failed route starts the next at once, and the earlier one still wins when it answers first", async () => {
    const tried: string[] = [];
    const result = await raceRoutes(["refused", "wi-fi", "tailnet"], {
      headStart: () => 60_000, signal: new AbortController().signal,
      attempt: async (route) => { tried.push(route); return route === "refused" ? { kind: "failed" } : { kind: "ok", value: route }; },
    });
    expect(result).toEqual({ won: "wi-fi" });
    expect(tried).toEqual(["refused", "wi-fi"]);
  });

  it("a final answer settles at once; a late winner is discarded", async () => {
    const discarded: string[] = [];
    let late: (outcome: RouteOutcome<string>) => void = () => {};
    const result = await raceRoutes<string, string>(["slow", "revoked"], {
      headStart: () => 1, signal: new AbortController().signal, discard: (value) => discarded.push(value),
      attempt: (route) => route === "slow" ? new Promise<RouteOutcome<string>>((resolve) => { late = resolve; }) : Promise.resolve({ kind: "final" }),
    });
    expect(result).toEqual({ outcomes: [undefined, { kind: "final" }] });
    late({ kind: "ok", value: "slow" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(discarded).toEqual(["slow"]);
  });

  it("gives a companion a short lead and an https address a longer one", () => {
    expect(routeHeadStart(lan)).toBe(COMPANION_HEAD_START_MS);
    expect(routeHeadStart(https)).toBe(HTTPS_HEAD_START_MS);
  });
});

describe("route try window", () => {
  it("gives a raced companion its own window and an https address the full one", () => {
    expect(routeTryMs(lan)).toBe(RACED_COMPANION_TRY_MS);
    expect(routeTryMs(https)).toBe(ROUTE_TRY_MS);
  });
});
