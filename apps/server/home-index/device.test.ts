import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { DeviceLink } from "../device-link/link.ts";
import { startHomeIndex } from "./device.ts";
import { indexWrite, type IndexView } from "./rows.ts";

type Answer = IndexView | { unchanged: true };

const SCOUT_ON_LAPTOP: IndexView = {
  version: 1, devices: [{ id: "self", name: "Self", alwaysOn: true }], bots: [{ id: "scout", owner: "laptop", name: "Scout" }], threads: [], order: [], sections: [],
};

let dataDir: string, started = 0;

function indexWith(home: () => string | null, readFrom: (home: string) => Promise<IndexView>, { online = [], laterFrom = () => new Promise<Answer>(() => {}) }: { online?: string[]; laterFrom?: () => Promise<Answer> } = {}) {
  const link = {
    id: "self", devices: () => online.map((id) => ({ id, online: true, self: false })), hasLeft: () => false, onLeftChanged: () => {},
    call: (from: string, _route: unknown, { after }: { after: number }) => (after ? laterFrom() : readFrom(from)),
  } as unknown as DeviceLink;
  return startHomeIndex({ link, lastListFile: join(dataDir, `${++started}.json`), home, ownRows: async () => ({ bots: [], threads: [] }), changed: () => {} });
}

describe("reading Home's list at once", () => {
  beforeEach(() => { vi.useFakeTimers(); dataDir = mkdtempSync(join(tmpdir(), "tako-home-list-")); });
  afterEach(() => { vi.useRealTimers(); rmSync(dataDir, { recursive: true, force: true }); });

  it("does not wait for the pause after a failed read", async () => {
    let answers = false;
    const index = indexWith(() => "server", async () => {
      if (!answers) throw new Error("not answering");
      return SCOUT_ON_LAPTOP;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(index.gap()).toBe("home-unreachable");

    answers = true;
    await index.readNow();
    expect(index.lastRead()?.bots).toMatchObject([{ id: "scout", owner: "laptop" }]);
  });

  it("waits for the new Home when Home changes before the old one answers", async () => {
    let home = "old";
    let oldAnswers = (_view: IndexView) => {};
    const index = indexWith(() => home, (from) => (from === "old" ? new Promise((resolve) => { oldAnswers = resolve; }) : Promise.resolve(SCOUT_ON_LAPTOP)));

    const read = index.readNow();
    home = "new";
    oldAnswers({ ...SCOUT_ON_LAPTOP, bots: [] });
    await read;
    expect(index.lastRead()?.bots).toMatchObject([{ id: "scout", owner: "laptop" }]);
  });

  it("waits until every online device is in the new Home's list, at most 2.5 seconds", async () => {
    let laptopWrites = (_view: IndexView) => {};
    const empty = { ...SCOUT_ON_LAPTOP, bots: [] };
    const index = indexWith(() => "new", async () => empty, { online: ["laptop"], laterFrom: () => new Promise((resolve) => { laptopWrites = resolve; }) });
    const read = index.readNow();
    await vi.advanceTimersByTimeAsync(1_000);
    laptopWrites({ ...SCOUT_ON_LAPTOP, version: 2, devices: [...empty.devices, { id: "laptop", name: "Laptop", alwaysOn: false }] });
    await read;
    expect(index.lastRead()?.bots).toMatchObject([{ id: "scout", owner: "laptop" }]);

    const silent = indexWith(() => "new", async () => empty, { online: ["laptop"] });
    let done = false;
    void silent.readNow().then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(2_400);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(true);
  });

  it("asks again without a pause when one read got lost on the way", async () => {
    const answers = [{ ...SCOUT_ON_LAPTOP, bots: [] }];
    const index = indexWith(() => "server", async () => answers.shift() ?? SCOUT_ON_LAPTOP, { laterFrom: vi.fn(() => new Promise<Answer>(() => {})).mockRejectedValueOnce(new Error("lost")) });
    await vi.advanceTimersByTimeAsync(0);
    expect(index.lastRead()?.bots).toMatchObject([{ id: "scout", owner: "laptop" }]);
  });

  it("tells Home a change again without a pause when it got lost on the way", async () => {
    let onHome: string[] = [], lost = false;
    const link = {
      id: "self", devices: () => [{ id: "self", name: "Self", alwaysOn: true, online: true, self: true }], hasLeft: () => false, onLeftChanged: () => {},
      call: async (_home: string, route: unknown, input: { bots: Array<{ name: string }> }) => {
        if (route !== indexWrite) return new Promise(() => {});
        if (!lost) { lost = true; throw new Error("lost"); }
        onHome = input.bots.map((bot) => bot.name);
        return { version: 1 };
      },
    } as unknown as DeviceLink;
    startHomeIndex({ link, lastListFile: join(dataDir, "list.json"), home: () => "server", ownRows: async () => ({ bots: [{ id: "scout", owner: "self", name: "Ranger" }], threads: [] }), changed: () => {} });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onHome).toEqual(["Ranger"]);
  });

  it("waits between looks for a Home while there is none", async () => {
    let looks = 0;
    const stopLooking = 1_000;
    indexWith(() => {
      if (++looks > stopLooking) throw new Error("looked without a pause");
      return null;
    }, async () => SCOUT_ON_LAPTOP);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(looks).toBeLessThan(stopLooking);
  });

  it("does not take a first Home's late \"unchanged\" for the list a second Home sent since", async () => {
    let home = "first";
    const waiting: Array<(answer: Answer) => void> = [];
    let firstAnswers = true;
    const index = indexWith(() => home, async (from) => {
      if (from === "first" && !firstAnswers) return new Promise<IndexView>(() => {});
      return { ...SCOUT_ON_LAPTOP, bots: [{ id: from, owner: "laptop", name: from }] };
    }, { laterFrom: () => new Promise((resolve) => { waiting.push(resolve); }) });
    await vi.advanceTimersByTimeAsync(0);
    home = "second";
    await vi.advanceTimersByTimeAsync(300);
    expect(index.lastRead()?.bots[0]).toMatchObject({ id: "second" });
    firstAnswers = false;
    home = "first";
    await vi.advanceTimersByTimeAsync(300);

    waiting[0]!({ unchanged: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(index.gap()).toBe("home-unreachable");
  });
});
