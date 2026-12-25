import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { COMPUTER_UNREACHABLE } from "../../../packages/shared/computer-unreachable.ts";
import { createConnectedReads } from "../connected-reads.ts";
import { CALENDAR, GMAIL, googleReads } from "../testing/fake-google.ts";
import { createUpdateHost } from "./update-host.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("the update report's runs", () => {
  it("marks a run that failed for want of its computer, never one that failed otherwise or went through", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "tako-update-host-")); dirs.push(dataDir);
    const host = createUpdateHost({ dataDir, version: "1.0.0", health: () => true, browser: async () => null, reads: async () => null, log: () => {},
      runs: () => [
        { id: "a", status: "failed", finishedAt: Date.now() + 1, error: COMPUTER_UNREACHABLE },
        { id: "b", status: "failed", finishedAt: Date.now() + 2, error: 'error during connect: Get "http://%2Frun%2Ftako-docker%2Fdocker.sock/v1.56/containers/json": EOF' },
        { id: "c", status: "failed", finishedAt: Date.now() + 3, error: "The model refused." },
        { id: "d", status: "completed", finishedAt: Date.now() + 4 },
      ] });
    expect(host.report().runs.map(r => [r.id, r.ok, r.infra ?? false])).toEqual([["a", false, true], ["b", false, true], ["c", false, false], ["d", true, false]]);
  });

  it("marks a run that failed for its task (its bot ended it as failed), never one the runtime broke", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "tako-update-host-")); dirs.push(dataDir);
    const host = createUpdateHost({ dataDir, version: "1.0.0", health: () => true, browser: async () => null, reads: async () => null, log: () => {},
      runs: () => [
        { id: "a", status: "failed", finishedAt: Date.now() + 1, failedFor: "bot_failed", error: "Nitter returned 403, so current post metrics could not be reconciled." },
        { id: "b", status: "failed", finishedAt: Date.now() + 2, failedFor: "restarted", error: "Tako restarted twice while this ran" },
        { id: "c", status: "failed", finishedAt: Date.now() + 3, error: "The assigned bot no longer exists" },
      ] });
    expect(host.report().runs.map(r => [r.id, r.task ?? false])).toEqual([["a", true], ["b", false], ["c", true]]);
  });
});

describe("the self-test after an update", () => {
  function setup() {
    const dataDir = mkdtempSync(join(tmpdir(), "tako-update-host-")); dirs.push(dataDir);
    const apps = googleReads(), betweenReads = { run: () => {} };
    const host = createUpdateHost({ dataDir, version: "1.0.0", health: () => true, browser: async () => null, reads: async () => { const session = await apps.reads.open("b1"); betweenReads.run(); return session; }, log: () => {}, runs: () => [] });
    return { ...apps, betweenReads, selfTest: host.selfTest };
  }

  it("reads Gmail and Google Calendar once each, and fails when a connected app can't be read", async () => {
    const s = setup();
    expect(await s.selfTest()).toMatchObject({ ok: true });
    const asked = (part: string) => s.google.asked.filter((path) => path.includes(part));
    expect([asked("/messages?"), asked("/events?")].map((paths) => paths.length)).toEqual([1, 1]);
    s.google.down.gmail = 500;
    expect(await s.selfTest()).toMatchObject({ ok: false });
  });

  it("fails when the list of connected apps itself can't be read any more", async () => {
    const s = setup();
    await s.selfTest();
    const broken = createConnectedReads({ accounts: async () => { throw new Error("unreadable"); }, choices: () => s.state.choices, mayRead: () => true, read: async () => ({}) });
    s.reads.open = broken.open;
    expect(await s.selfTest()).toMatchObject({ ok: false });
  });

  it("passes when the person disconnected every app since", async () => {
    const s = setup();
    await s.selfTest();
    s.setAccounts([]);
    expect(await s.selfTest()).toMatchObject({ ok: true });
  });

  it("doesn't hold an update back for an ended sign-in or a Home that is offline", async () => {
    const s = setup();
    const readable = { ok: true, checks: { "connector:gmail": "ok", "connector:googlecalendar": "ok" } };
    expect(await s.selfTest()).toMatchObject(readable);
    s.setAccounts([{ ...GMAIL, needsReconnect: true }, CALENDAR]);
    expect(await s.selfTest()).toMatchObject({ ok: true });
    s.setAccounts([GMAIL, CALENDAR]);
    expect(await s.selfTest()).toMatchObject(readable);
    s.betweenReads.run = () => { s.state.homeOffline = true; };
    expect(await s.selfTest()).toMatchObject({ ok: true });
  });
});
