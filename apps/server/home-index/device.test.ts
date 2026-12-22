import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { DeviceLink } from "../device-link/link.ts";
import { startHomeIndex } from "./device.ts";
import type { IndexView } from "./rows.ts";

const SCOUT_ON_LAPTOP: IndexView = {
  version: 1, devices: [{ id: "self", name: "Self", alwaysOn: true }], bots: [{ id: "scout", owner: "laptop", name: "Scout" }], groups: [], threads: [], order: [], sections: [],
};

function indexWith(home: () => string, readFrom: (home: string) => Promise<IndexView>) {
  const link = {
    id: "self", devices: () => [], hasLeft: () => false, onLeftChanged: () => {},
    call: (from: string, _route: unknown, { after }: { after: number }) => (after ? new Promise(() => {}) : readFrom(from)),
  } as unknown as DeviceLink;
  return startHomeIndex({ link, home, ownRows: async () => ({ bots: [], groups: [], threads: [] }), changed: () => {} });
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
});
