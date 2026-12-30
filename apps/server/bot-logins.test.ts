import { afterEach, describe, expect, it } from "vite-plus/test";

import { BotLogins } from "./bot-logins.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { localVault } from "./home/vault.ts";
import { LoginStore } from "./login-store.ts";
import type { OnePasswordLogins } from "./onepassword.ts";
import type { SavedSecretStore } from "./saved-secrets.ts";
import { vaultOps } from "./vault-ops.ts";
import { FakeLoginPage } from "./testing/fake-login-page.ts";

let page: FakeLoginPage | null = null;
afterEach(() => { page?.close(); page = null; });

describe("a saved login a site refused", () => {
  const homes: string[] = [];
  afterEach(() => { for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true }); });
  function saved() {
    const dataDir = mkdtempSync(join(tmpdir(), "tako-logins-"));
    homes.push(dataDir);
    const store = new LoginStore({ dataDir });
    const onePassword = { candidates: () => [], sitesFor: () => [], markUsed: () => {}, fresh: async () => {} } as unknown as OnePasswordLogins;
    const login = store.create({ site: "instagram.com", hosts: ["www.instagram.com"], exactHost: false, username: "me", password: "fake-old-pass",
      totp: { secret: "JBSWY3DPEHPK3PXP", algorithm: "SHA1", digits: 6, period: 30 }, source: "card", bots: ["b1"] });
    return { store, logins: new BotLogins(localVault(vaultOps({ logins: store, onePassword, secrets: {} as SavedSecretStore }))), id: login.id };
  }

  it("is removed on a clear wrong-password signal, and only its 2FA key when a code was refused", async () => {
    const one = saved();
    expect(await one.logins.rejected(one.id, "code", "invalid")).toEqual({ site: "instagram.com", host: "www.instagram.com", change: "removedTotp" });
    expect(one.store.list()).toMatchObject([{ hasTotp: false, username: "me" }]);
    expect(await one.logins.rejected(one.id, "login", "invalid")).toMatchObject({ change: "removed" });
    expect(one.store.list()).toEqual([]);
  });

  it("is left alone on a temporary failure, marked once when unsure, and unmarked by a new password", async () => {
    const one = saved();
    expect(await one.logins.rejected(one.id, "login", "transient")).toBeNull();
    expect(one.store.list()[0]!.needsCheck).toBeUndefined();
    expect(await one.logins.rejected(one.id, "login", "check")).toMatchObject({ change: "flagged" });
    expect(await one.logins.rejected(one.id, "login", "check")).toBeNull();
    expect(one.store.list()[0]!.needsCheck).toBeTypeOf("number");
    one.store.update(one.id, { password: "fake-new-pass" });
    expect(one.store.list()[0]!.needsCheck).toBeUndefined();
  });

  it("given for one task only, is forgotten when wrong, and an unknown id changes nothing", async () => {
    const one = saved();
    const once = one.logins.keepOnce("b1", "example.com", { username: "x", password: "fake-pass", totp: null });
    expect(await one.logins.rejected(once, "login", "check")).toBeNull();
    expect(await one.logins.rejected(once, "login", "invalid")).toMatchObject({ change: "forgotten" });
    expect(await one.logins.has("b1", "example.com")).toBe(false);
    expect(await one.logins.rejected("1password-item", "login", "invalid")).toBeNull();
  });
});
