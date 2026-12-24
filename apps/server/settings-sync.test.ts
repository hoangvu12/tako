import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vite-plus/test";

import type { AppConfig } from "./config.ts";
import { createSettingsSync } from "./settings-sync.ts";

let dir = "";
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

it("keeps a preference changed here while another place's default account is being taken over", async () => {
  dir = mkdtempSync(join(tmpdir(), "settings-sync-"));
  const defaults: Record<string, string> = {};
  const sync = createSettingsSync({
    dataDir: dir, config: () => ({}) as AppConfig, saveConfig: async () => ({ ok: true }), place: { id: "here", label: "here" }, now: () => 1_000,
    appAccounts: { defaults: () => defaults, set: async (slug, accountId) => { defaults[slug] = accountId!; sync.setUi("dusk-skin", "paper", 1_500); } },
  });
  expect(await sync.put("ui.dusk-font", "inter", 1_200)).toEqual({ ok: true });
  expect(await sync.put("app.gmail.account", "work", 2_000)).toEqual({ ok: true });
  expect(sync.ui()).toMatchObject({ "dusk-skin": { value: "paper", at: 1_500 }, "dusk-font": { value: "inter", at: 1_200 } });
  expect(sync.values(["app.gmail.account"], false)).toEqual({ "app.gmail.account": "work" });
});
