import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { DeviceLink } from "../device-link/link.ts";
import { startHomeIndex } from "./device.ts";
import type { IndexView } from "./rows.ts";

const SCOUT_ON_LAPTOP: IndexView = {
  version: 1, devices: [{ id: "self", name: "Self", alwaysOn: true }], bots: [{ id: "scout", owner: "laptop", name: "Scout" }], threads: [], order: [], sections: [],
};

function indexWith(home: () => string, readFrom: (home: string) => Promise<IndexView>, { online = [], laterFrom = () => new Promise<IndexView>(() => {}) }: { online?: string[]; laterFrom?: () => Promise<IndexView> } = {}) {
  const link = {
    id: "self", devices: () => online.map((id) => ({ id, online: true, self: false })), hasLeft: () => false, onLeftChanged: () => {},
    call: (from: string, _route: unknown, { after }: { after: number }) => (after ? laterFrom() : readFrom(from)),
  } as unknown as DeviceLink;
  return startHomeIndex({ link, home, ownRows: async () => ({ bots: [], threads: [] }), changed: () => {} });
}

describe("reading Home's list at once", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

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
});
