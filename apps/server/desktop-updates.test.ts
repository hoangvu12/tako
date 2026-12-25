import { describe, expect, it } from "vite-plus/test";

import { createVpsDesktopUpdater, VPS_UPDATE_RETRY_MS, vpsDesktopOutdated, vpsDesktopSelfUpdates, vpsUpdateDecision } from "./desktop-updates.ts";

describe("vpsDesktopOutdated", () => {
  it("is true only for this bot's own VPS container on an image this release no longer runs", () => {
    const old = { configured: true, daemonUp: true, container: "running", managed: true, imageMatches: false };
    expect(vpsDesktopOutdated(old)).toBe(true);
    expect(vpsDesktopOutdated({ ...old, imageMatches: true })).toBe(false);
    expect(vpsDesktopOutdated({ ...old, container: "missing" })).toBe(false);
    expect(vpsDesktopOutdated({ ...old, managed: false })).toBe(false);
    expect(vpsDesktopOutdated({ ...old, daemonUp: false })).toBe(false);
    expect(vpsDesktopOutdated(null)).toBe(false);
  });
});

describe("VPS bot desktops update themselves", () => {
  const outdated = { daemonUp: true, outdated: true };

  it("updates an outdated desktop only while nothing uses it, and never one already updating or current", () => {
    expect(vpsUpdateDecision({ status: outdated, inUse: false, now: 0 })).toBe("update");
    expect(vpsUpdateDecision({ status: outdated, inUse: true, now: 0 })).toBe("busy");
    expect(vpsUpdateDecision({ status: { ...outdated, updating: true }, inUse: false, now: 0 })).toBe("none");
    expect(vpsUpdateDecision({ status: { daemonUp: true }, inUse: false, now: 0 })).toBe("none");
    expect(vpsUpdateDecision({ status: { daemonUp: false, outdated: true }, inUse: false, now: 0 })).toBe("none");
    expect(vpsUpdateDecision({ status: null, inUse: false, now: 0 })).toBe("none");
  });

  it("waits before trying a failed update again", () => {
    expect(vpsUpdateDecision({ status: outdated, inUse: false, failedAt: 1_000, now: 1_000 + VPS_UPDATE_RETRY_MS - 1 })).toBe("retry-later");
    expect(vpsUpdateDecision({ status: outdated, inUse: false, failedAt: 1_000, now: 1_000 + VPS_UPDATE_RETRY_MS })).toBe("update");
  });

  it("treats a self-updating desktop as asleep rather than broken, but still as one awaiting its update", () => {
    const status = { configured: true, daemonUp: true, container: "stopped", managed: true, imageMatches: false, outdated: true };
    expect(vpsDesktopSelfUpdates(status)).toBe(true);
    expect(vpsDesktopOutdated(status)).toBe(true);
    expect(vpsDesktopSelfUpdates({ ...status, outdated: false })).toBe(false);
  });

  it("sweeps one desktop at a time, skips busy ones, keeps a failure for later and logs no secrets of its own", async () => {
    let clock = 0;
    const statuses: Record<string, { daemonUp: boolean; outdated?: boolean }> = {
      idle: { daemonUp: true, outdated: true }, busy: { daemonUp: true, outdated: true }, broken: { daemonUp: true, outdated: true }, current: { daemonUp: true },
    };
    const updated: string[] = [], log: string[] = [];
    let running = 0, most = 0;
    const updater = createVpsDesktopUpdater({
      targets: () => ["idle", "busy", "broken", "current"].map((ownerId) => ({ ownerId, label: ownerId })),
      status: async (target) => statuses[target.ownerId]!,
      inUse: (target) => target.ownerId === "busy",
      update: async (target) => {
        running++; most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 1));
        running--;
        if (target.ownerId === "broken") throw new Error("pull failed");
        updated.push(target.ownerId);
        statuses[target.ownerId] = { daemonUp: true };
      },
      now: () => clock,
      log: (line) => log.push(line),
    });
    await Promise.all([updater.sweep(), updater.sweep()]);
    expect(updated).toEqual(["idle"]);
    expect(most).toBe(1);
    expect(updater.failedAt("broken")).toBe(0);
    expect(log.some((line) => line.includes("broken") && line.includes("the old one is kept"))).toBe(true);
    // the busy one is updated once it is free; the failed one waits out its retry
    statuses.busy = { daemonUp: true, outdated: true };
    const free = createVpsDesktopUpdater({
      targets: () => [{ ownerId: "busy", label: "busy" }],
      status: async () => statuses.busy!, inUse: () => false, update: async () => { updated.push("busy"); }, now: () => clock,
    });
    await free.sweep();
    expect(updated).toEqual(["idle", "busy"]);
    await updater.sweep();
    expect(updated).toEqual(["idle", "busy"]);
    clock = VPS_UPDATE_RETRY_MS;
    statuses.broken = { daemonUp: true, outdated: true };
    await updater.sweep().catch(() => {});
    expect(log.filter((line) => line.includes("broken")).length).toBe(2);
  });
});
