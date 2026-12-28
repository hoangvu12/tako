import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { StoreChange } from "../store.ts";
import { linkDevices, type LinkedDevice } from "../testing/linked-devices.ts";
import { startHomeIndex } from "./device.ts";
import { serveIndexOnHome } from "./on-home.ts";
import { indexRead, indexWrite, type IndexView, type KnownView } from "./rows.ts";

const SOON = { timeout: 20_000, interval: 50 };
const HOME = "device-server";

let home: LinkedDevice, laptop: LinkedDevice, close: () => Promise<void>;
let isHome: boolean, sections: string[], sectionsChanged: () => void;

function serve() {
  serveIndexOnHome({
    dataDir: home.dataDir, link: home.link, isHome: () => isHome, homeChosenAt: () => 1,
    store: { get sections() { return sections; }, onChange: (listener: (change: StoreChange) => void) => { sectionsChanged = () => listener({ type: "sections" }); return () => {}; } },
  });
}
const read = (after: number) => laptop.link.call(HOME, indexRead, { after, waitMs: 0 });
const readAll = async () => await read(0) as IndexView;
const listBot = (name: string) => laptop.link.call(HOME, indexWrite, { device: { name: "laptop", alwaysOn: false }, bots: [{ id: "scout", owner: laptop.link.id, name }], threads: [] });

beforeEach(async () => {
  [isHome, sections] = [true, []];
  const linked = await linkDevices(["server", "laptop"], () => HOME);
  close = linked.close;
  [home, laptop] = linked.devices as [LinkedDevice, LinkedDevice];
  serve();
  await vi.waitFor(() => listBot("Scout"), SOON);
}, 40_000);
afterEach(() => close());

describe("reading the shared list from Home", { timeout: 40_000 }, () => {
  it("answers \"unchanged\" only to a device that has the newest list", async () => {
    const first = await readAll();
    expect(first.bots).toMatchObject([{ name: "Scout" }]);
    expect(await read(first.version)).toEqual({ unchanged: true });

    await listBot("Ranger");
    expect(await read(first.version)).toMatchObject({ bots: [{ name: "Ranger" }] });
    expect(await readAll()).toMatchObject({ bots: [{ name: "Ranger" }] });
  });

  it("sends the list to a device whose version is ahead of Home's, as after Home's clock was set back", async () => {
    const { version } = await readAll();
    expect(await read(version + 60_000)).toMatchObject({ version, bots: [{ name: "Scout" }] });
  });

  it("sends sections that changed while this device was briefly not Home", async () => {
    const { version } = await readAll();
    isHome = false;
    sections = ["Research"];
    sectionsChanged();
    isHome = true;
    expect(await read(version)).toMatchObject({ sections: ["Research"] });
  });

  it("keeps a device's list through an idle wait and a restart of Home, and still brings it the next change", async () => {
    const shown: Array<KnownView | null> = [];
    const index = startHomeIndex({ link: { ...laptop.link, call: (id, route, input, options) => laptop.link.call(id, route, "waitMs" in Object(input) ? { ...Object(input), waitMs: 100 } : input, options) }, lastListFile: join(laptop.dataDir, "home-list.json"), home: () => HOME, ownRows: async () => ({ bots: [{ id: "scout", owner: laptop.link.id, name: "Scout" }], threads: [] }), changed: (view) => { shown.push(view); } });
    await vi.waitFor(() => expect(index.lastRead()?.bots).toMatchObject([{ name: "Scout" }]), SOON);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(shown).not.toContain(null);
    expect(index.lastRead()?.bots).toMatchObject([{ name: "Scout" }]);
    expect(index.gap()).toBeNull();

    serve();
    sections = ["Research"];
    sectionsChanged();
    await vi.waitFor(() => expect(index.lastRead()).toMatchObject({ bots: [{ name: "Scout" }], sections: ["Research"] }), SOON);
  });
});
