import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";

import type { AppConfig } from "../config.ts";
import { devicesWithHome, regularLooks, SHOWS, type Synced } from "../testing/devices-with-home.ts";
import type { LinkedDevice } from "../testing/linked-devices.ts";
import { createSharedSettings } from "./settings.ts";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

interface Before { config: AppConfig; changedAt?: Record<string, number>; ui?: Record<string, string>; accounts?: Record<string, string>; refuses?: string }

function settingsOf(device: LinkedDevice, name: string, before: Before, soon: () => void) {
  const here = { config: before.config, file: "read" as "read" | "missing" | "unreadable", accounts: before.accounts ?? {}, refuses: before.refuses };
  const seen = Object.fromEntries(Object.entries(before.changedAt ?? {}).map(([key, at]) => [key, { digest: "", at }]));
  writeFileSync(join(device.dataDir, "settings-sync.json"), JSON.stringify({ seen, ui: before.ui ?? {} }));
  const settings = createSharedSettings({
    dataDir: device.dataDir, self: () => ({ name }), config: () => here.config, configFile: () => here.file, heldOnHome: () => [], prefsChanged: () => {}, changed: soon,
    fetchPicture: async () => true,
    appAccounts: { defaults: () => here.accounts, set: async (slug, id) => { here.accounts = { ...here.accounts, [slug]: id! }; } },
    async saveConfig(patch) {
      if (Object.hasOwn(patch, here.refuses ?? "")) return { ok: false, status: 409, error: "not now" };
      const { profile, ...rest } = patch as AppConfig;
      here.config = { ...here.config, ...rest, ...(profile ? { profile: { ...here.config.profile, ...profile } } : {}) };
      return { ok: true };
    },
  });
  const choose = (change: Partial<AppConfig>) => {
    here.config = { ...here.config, ...change };
    settings.touch();
  };
  return { here, settings, choose, docs: [settings.doc] };
}
type Settings = Synced<ReturnType<typeof settingsOf>>;

async function desktopAndLaptop(desktop: Before, laptop: Before) {
  const { devices, close } = await devicesWithHome(["desktop", "laptop"], (device, name, soon) => settingsOf(device, name, name === "desktop" ? desktop : laptop, soon));
  closers.push(close);
  for (const { settings } of devices) settings.start();
  return devices as [Settings, Settings];
}
const skin = ({ settings }: Settings) => settings.ui()["dusk-skin"]!.value;

it("the first time, the later choice is used on both, what only one had reaches the other, and the earlier choice is offered", async () => {
  const [desk, book] = await desktopAndLaptop(
    { config: { language: "de", profile: { name: "Alex" } }, changedAt: { language: 100, "ui.dusk-skin": 900 }, ui: { "dusk-skin": "midnight" } },
    { config: { language: "fr", talkingStyle: "casual" }, changedAt: { language: 200, "ui.dusk-skin": 300 }, ui: { "dusk-skin": "linen" }, accounts: { gmail: "work" } },
  );
  await vi.waitFor(() => {
    for (const one of [desk, book]) {
      expect(one.here).toMatchObject({ config: { language: "fr", talkingStyle: "casual", profile: { name: "Alex" } }, accounts: { gmail: "work" } });
      expect(skin(one)).toBe("midnight");
      expect(one.settings.kept.list()).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "language", value: "de", from: "desktop", at: 100 }),
        expect.objectContaining({ name: "ui.dusk-skin", value: "linen", from: "laptop", at: 300 }),
      ]));
    }
  }, SHOWS);
  const offered = (key: string) => desk.settings.kept.list().find((one) => one.name === key)!.id;
  await desk.settings.kept.use(offered("language"));
  desk.settings.kept.remove(offered("ui.dusk-skin"));
  await vi.waitFor(() => {
    for (const one of [desk, book]) expect([one.here.config.language, skin(one), one.settings.kept.list()]).toEqual(["de", "midnight", []]);
  }, SHOWS);
}, 60_000);

it("a config file that can't be read or is gone clears nothing on any device, and the shared settings come back when it can be written", async () => {
  const [desk, book] = await desktopAndLaptop({ config: { language: "de", talkingStyle: "native" } }, { config: {} });
  await vi.waitFor(() => { expect(book.here.config).toMatchObject({ language: "de", talkingStyle: "native" }); }, SHOWS);
  Object.assign(book.here, { config: {}, file: "unreadable" });
  await regularLooks(1);
  expect(desk.here.config).toMatchObject({ language: "de", talkingStyle: "native" });
  book.here.file = "missing";
  book.settings.start();
  await vi.waitFor(() => { expect(book.here.config).toMatchObject({ language: "de", talkingStyle: "native" }); }, SHOWS);
  expect(desk.here.config).toMatchObject({ language: "de", talkingStyle: "native" });
}, 60_000);

it("a setting one device can't take now stays the person's choice everywhere else, and later changes still arrive", async () => {
  const [desk, book] = await desktopAndLaptop({ config: { talkingStyle: "warm" } }, { config: { talkingStyle: "warm" }, refuses: "talkingStyle" });
  desk.choose({ talkingStyle: "casual" });
  desk.choose({ language: "de" });
  await vi.waitFor(() => { expect(book.here.config.language).toBe("de"); }, SHOWS);
  await regularLooks(1);
  expect([desk.here.config.talkingStyle, book.here.config.talkingStyle]).toEqual(["casual", "warm"]);
  book.here.refuses = undefined;
  desk.choose({ language: "fr" });
  await vi.waitFor(() => { expect(book.here.config).toMatchObject({ language: "fr", talkingStyle: "casual" }); }, SHOWS);
}, 60_000);
