// @vitest-environment happy-dom
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { publishLiveFrame, publishMissedFrames } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { LoginSummary } from "../../../../../../packages/shared/logins";
import { control, onScreen, press, says, settled, type, until } from "@/components/organisms/skills/testing/skills-screen";
import { close, contactNamed, field, hold, leaveVault, loginNamed, openVault, reads, row, secretNamed, sent, show, vault, writes } from "./vault-screen";

vi.mock("@/lib/sealed-send", () => ({
  sendSealed: async (purpose: string, target: string[], values: Record<string, string>, send: (sealed: unknown) => Promise<unknown>) => {
    const names = Object.keys(values).filter((name) => values[name]).sort();
    return send(names.length ? `${purpose}|${target.join("|")}|${names.join(",")}` : null);
  },
}));
const { VaultNewItem } = await import("./LoginsSettings");
const { VaultPane } = await import("@/components/organisms/settings/SettingsPanes");
const { loadLocale, setLocale } = await import("@/lib/i18n");

const CARD_LOGIN = loginNamed("l1", "example.com", { hosts: ["example.com", "login.microsoftonline.com"], username: "alice@example.com", hasTotp: true, source: "card", bots: ["pepper"], lastUsedAt: Date.now() - 120_000 });
const SHARED_LOGIN = loginNamed("l2", "example.org", { hosts: ["crm.example.org"] });
const TENANT_LOGIN = loginNamed("l3", "okta.com", { hosts: ["acme.okta.com"], exactHost: true, username: "ops" });
const VAULT_LOGIN = loginNamed("1password:v1:i1:example.com", "example.com", { hosts: ["vault.example.com"], username: "vault-user", source: "1password", createdAt: 0 });
const ON = { connected: true, vaults: [{ id: "v1", title: "Shared", items: 1, bots: "all" as const }], items: 1 };
const ALL = ["/api/logins", "/api/saved-secrets", "/api/vault/contacts"];

beforeEach(() => { forgetAnswers(); openVault(); });
afterEach(leaveVault);

async function open(...logins: LoginSummary[]) {
  if (logins.length) vault.logins = logins;
  show(VaultNewItem, VaultPane);
  await until(() => control(/^All/) && !document.querySelector("[aria-busy=true]"));
}
const startNew = async (item: string) => {
  await press("New item");
  const row = await until(() => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((one) => one.textContent === item));
  flushSync(() => row.click());
};
const typeIn = async (name: string, text: string) => type(await field(name), text);
const pick = (one: HTMLElement) => flushSync(() => one.click());
const choice = (kind: "radio" | "checkbox", words: string) => until(() => [...document.querySelectorAll("label")].find((label) => label.textContent === words)?.querySelector<HTMLButtonElement>(`[role=${kind}]`));
const isChosen = (one: HTMLElement) => one.getAttribute("aria-checked") === "true";
const listChanged = (list: "logins" | "saved-secrets" | "contacts") => publishLiveFrame({ kind: "list.changed", list });

describe("the vault in Settings", () => {
  it("lists each login by site, the sign-in hosts it also fills on, username, 2FA, source, who may use it and last use", async () => {
    await open(CARD_LOGIN, SHARED_LOGIN, TENANT_LOGIN);
    const read = (site: string) => { const found = row(site)!; return `${found.textContent} | ${[...found.querySelectorAll("[title]")].map((one) => one.getAttribute("title")).join()}`; };
    for (const words of ["example.com", "alice@example.com", "Also signs in on login.microsoftonline.com", "2FA", "Saved from a chat · Pepper · Used 2 minutes ago"]) expect(read("alice@")).toContain(words);
    for (const words of ["Added here · All bots · Not used yet", "Also signs in on crm.example.org"]) expect(read("example.org")).toContain(words);
    expect(read("okta.com")).toContain("Only on acme.okta.com");
  });

  it("says in the app's language when a login was last used", async () => {
    await loadLocale("de");
    try {
      vault.logins = [CARD_LOGIN];
      show(VaultPane);
      await until(() => [...document.querySelectorAll("[title]")].some((one) => one.getAttribute("title")!.includes("vor 2 Minuten")));
    } finally { setLocale("en"); }
  });

  it("adds a login for the bots chosen, and keeps nothing it was typed once saved", async () => {
    await open();
    expect(onScreen()).toContain("No logins or secrets yet");
    await startNew("Add login");
    await typeIn("site", "crm.example.org");
    await typeIn("username", "team");
    await typeIn("password", "fake-typed-pass");
    pick(await choice("radio", "Only these bots"));
    pick(await choice("checkbox", "Pepper"));
    await press("Save login");
    await until(() => row("crm.example.org") && !document.querySelector("[data-login-form]:not([data-leaving] *)"));
    expect(writes()).toEqual([{ to: "POST /api/logins", body: { site: "crm.example.org", username: "team", sealed: "login.create|crm.example.org|team|password", bots: ["pepper"] } }]);
    expect(document.body.innerHTML).not.toContain("fake-typed-pass");
  });

  it("keeps a new login to its exact address when asked", async () => {
    await open();
    await startNew("Add login");
    await typeIn("site", "acme.okta.com");
    await typeIn("password", "fake-tenant-pass");
    const exact = await choice("checkbox", "Only on this exact address, not elsewhere on its site");
    expect(isChosen(exact)).toBe(false);
    pick(exact);
    await press("Save login");
    await until(() => writes().length);
    expect(writes()[0]!.body).toEqual({ site: "acme.okta.com", username: "", sealed: "login.create|acme.okta.com||password", bots: "all", exactHost: true });
  });

  it("replaces a password, keeps the 2FA key unless asked, and changes who may use it", async () => {
    await open(CARD_LOGIN);
    await press("Change the login for example.com");
    expect((await field("password")).value).toBe("");
    await typeIn("password", "fake-new-pass");
    pick(await choice("radio", "All bots"));
    await press("Save changes");
    await until(() => writes().length);
    expect(writes()).toEqual([{ to: "PATCH /api/logins/l1", body: { sealed: "login.update|l1|password", bots: "all" } }]);
  });

  it("keeps a login to its sign-in hosts, or lets it fill on its whole site again", async () => {
    await open(CARD_LOGIN);
    await press("Change the login for example.com");
    pick(await choice("checkbox", "Only on example.com, login.microsoftonline.com, not elsewhere on example.com"));
    await press("Save changes");
    await until(() => writes().length);
    expect(writes()[0]!.body).toEqual({ bots: ["pepper"], exactHost: true });
  });

  it("deletes only on a second click, and says in the login's own window and on its row why it could not", async () => {
    await open(CARD_LOGIN);
    vault.refused["DELETE /api/logins/l1"] = "The vault is locked.";
    await press("Change the login for example.com");
    await press("Delete the login for example.com");
    expect(writes()).toEqual([]);
    await press("Delete for good");
    await until(() => document.querySelector("[role=dialog] [role=alert]")?.textContent === "The vault is locked.");
    expect(row("example.com")!.textContent).toContain("The vault is locked.");
    vault.refused = {};
    await press("Delete for good");
    await says("No logins or secrets yet");
  });

  it("removes a secret on a second click, and keeps its window with the reason when that is refused", async () => {
    vault.secrets = [secretNamed("s1", "Shop key")];
    await open();
    vault.refused["DELETE /api/saved-secrets/s1"] = "Not now.";
    await press("Shop key");
    await press("Remove Shop key");
    await press("Remove for good");
    await until(() => document.querySelector("[role=dialog] [role=alert]")?.textContent === "Not now.");
    vault.refused = {};
    await press("Remove for good");
    await says("No logins or secrets yet");
  });

  it("connects 1Password with a masked token it then forgets, lists its logins read-only, and disconnects", async () => {
    vault.onePasswordLogins = [VAULT_LOGIN];
    await open();
    await startNew("1Password");
    const token = await field("onePasswordToken");
    expect(token.type).toBe("password");
    type(token, "ops_fake-typed-token");
    await press("Connect 1Password");
    await says("Connected to Shared · 1 login with a website");
    expect(writes()).toEqual([{ to: "POST /api/logins/1password", body: { sealed: "onepassword.connect||token" } }]);
    expect(document.body.innerHTML).not.toContain("ops_fake-typed-token");
    expect(row("vault-user")!.querySelectorAll("button")).toHaveLength(0);
    await until(() => control("Disconnect")?.disabled === false);
    await press("Disconnect");
    await says("Bots can't use its logins until you paste a token again.");
    expect(writes()).toHaveLength(1);
    flushSync(() => [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].find((one) => one.textContent === "Disconnect")!.click());
    await until(() => !row("vault-user") && !onScreen().includes("Connected to Shared"));
  });

  it("goes back to all logins when 1Password is disconnected while its own list is open", async () => {
    Object.assign(vault, { onePassword: ON, onePasswordLogins: [VAULT_LOGIN], logins: [SHARED_LOGIN] });
    await open();
    await startNew("1Password");
    await until(() => !row("example.org"));
    vault.onePassword = { connected: false };
    listChanged("logins");
    await until(() => row("example.org"));
  });

  it("counts the token window as closed once 1Password is connected elsewhere: a refusal shows, and it does not come back", async () => {
    await open(SHARED_LOGIN);
    await startNew("1Password");
    await field("onePasswordToken");
    vault.onePassword = ON;
    listChanged("logins");
    await until(() => control("Disconnect"));
    vault.refused["DELETE /api/logins/1password"] = "1Password could not be disconnected.";
    const disconnect = async () => {
      await press("Disconnect");
      const yes = await until(() => [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].find((one) => one.textContent === "Disconnect"));
      pick(yes);
      await until(() => !document.querySelector("[role=alertdialog]"));
    };
    await disconnect();
    await says("1Password could not be disconnected.");
    vault.refused = {};
    await disconnect();
    await until(() => !control("Disconnect"));
    expect(document.querySelector("[name=onePasswordToken]")).toBeNull();
  });

  it("keeps a 1Password vault to the bots chosen for it, on the same screen", async () => {
    Object.assign(vault, { onePassword: ON, onePasswordLogins: [VAULT_LOGIN] });
    await open();
    await says("1 login · All bots");
    await press("Change who can use Shared");
    pick(await choice("radio", "Only these bots"));
    pick(await choice("checkbox", "Quill"));
    await press("Save changes");
    await says("1 login · Quill");
    expect(writes()).toEqual([{ to: "PATCH /api/logins/1password/vaults/v1", body: { bots: ["quill"] } }]);
  });

  it("New item, 1Password shows the connected 1Password", async () => {
    Object.assign(vault, { onePassword: ON, onePasswordLogins: [VAULT_LOGIN], logins: [SHARED_LOGIN] });
    await open();
    await startNew("1Password");
    await until(() => row("vault-user") && !row("example.org"));
  });

  it("says why 1Password refused a token, and forgets both once closed", async () => {
    await open();
    vault.refused["POST /api/logins/1password"] = "1Password did not accept the token.";
    await startNew("1Password");
    await typeIn("onePasswordToken", "ops_fake-wrong");
    await press("Connect 1Password");
    await says("1Password did not accept the token.");
    await press("Cancel");
    await until(() => !document.querySelector("[role=dialog]"));
    await startNew("1Password");
    expect((await field("onePasswordToken")).value).toBe("");
    expect(onScreen()).not.toContain("1Password did not accept the token.");
  });

  it("says the logins couldn't be loaded, still shows the secrets, and gets the logins on Try again", async () => {
    vault.secrets = [secretNamed("s1", "Shop key")];
    vault.refused["GET /api/logins"] = "The vault is locked.";
    await open(SHARED_LOGIN);
    expect(onScreen()).toContain("Could not load saved logins.");
    expect(row("Shop key")).toBeDefined();
    vault.refused = {};
    await press("Try again");
    await until(() => row("example.org") && !onScreen().includes("Could not load saved logins."));
  });

  it("is for admins only", async () => {
    vault.scopes = ["client"];
    show(VaultPane);
    await says("Only an admin of this installation can see and change saved logins.");
  });

  it("saves a new contact and deletes one after a yes", async () => {
    vault.contacts = [contactNamed("c1", "Asha Rao")];
    await open();
    await press("Add contact");
    type(await until(() => document.querySelector<HTMLInputElement>('[data-contact-field="name"]')), "Ben");
    await press("Save");
    await until(() => control(/^Ben/) && !document.querySelector("[role=dialog]"));
    await press(/^Asha Rao/);
    await press("Delete contact");
    await says("Delete Asha Rao?");
    flushSync(() => [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].find((one) => one.textContent === "Delete contact")!.click());
    await until(() => !control(/^Asha Rao/));
  });
});

describe("opening the vault again", () => {
  const fill = () => Object.assign(vault, { logins: [SHARED_LOGIN], secrets: [secretNamed("s1", "Shop key")], contacts: [contactNamed("c1", "Asha Rao")] });
  const isWhole = () => Boolean(row("example.org") && row("Shop key") && control(/^Asha Rao/));

  it("shows the logins, secrets and contacts at once and asks nothing", async () => {
    fill();
    await open();
    await settled();
    expect(reads()).toEqual(ALL);
    close();
    show(VaultPane);
    expect(isWhole()).toBe(true);
    await settled();
    expect(reads()).toEqual(ALL);
  });

  it.each([
    ["logins", () => { vault.logins = [SHARED_LOGIN, CARD_LOGIN]; }, "/api/logins", "alice@example.com"],
    ["saved-secrets", () => { vault.secrets = [...vault.secrets, secretNamed("s2", "Bank key")]; }, "/api/saved-secrets", "Bank key"],
    ["contacts", () => { vault.contacts = [...vault.contacts, contactNamed("c2", "Ben")]; }, "/api/vault/contacts", "Ben"],
  ] as const)("after a change of the %s while it was closed it asks for those alone, with the old ones on screen meanwhile", async (list, change, address, words) => {
    fill();
    await open();
    close();
    change();
    listChanged(list);
    await settled();
    expect(reads()).toEqual(ALL);
    const release = hold();
    show(VaultPane);
    expect(isWhole()).toBe(true);
    release();
    await says(words);
    expect(reads()).toEqual([...ALL, address].sort());
  });

  it("keeps everything when a refresh fails, says so once for the list and once for the contacts, and Try again clears both", async () => {
    fill();
    await open();
    vault.refused = Object.fromEntries(ALL.map((address) => [`GET ${address}`, "Down."]));
    publishMissedFrames();
    const again = () => [...document.querySelectorAll<HTMLButtonElement>("button")].filter((one) => one.textContent === "Couldn't refresh. Try again");
    await until(() => again().length === 2);
    expect(isWhole()).toBe(true);
    vault.refused = {};
    flushSync(() => again().forEach((one) => one.click()));
    await until(() => again().length === 0);
    expect(isWhole()).toBe(true);
  });

  it("shows no contact before the list above it is in, so nothing is pushed down", async () => {
    fill();
    const answers = globalThis.fetch, gate: { open: () => void } = { open: () => {} };
    const isOpen = new Promise<void>((done) => { gate.open = done; });
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => { if (input === "/api/logins") await isOpen; return answers(input, init); });
    show(VaultPane);
    await until(() => sent.some(({ to }) => to === "GET /api/vault/contacts"));
    await settled();
    expect(control("Add contact")).toBeUndefined();
    gate.open();
    await until(isWhole);
  });
});

describe("copying from the vault to another place", () => {
  const VPS = { key: "server:https://vps.test", kind: "server", label: "Ubuntu VPS" };
  const REFUSED = "Ubuntu VPS could not keep this login.";
  const desktop = (vaultCopy: object) => vi.stubGlobal("takoDesktop", { vaultCopy: { places: async () => ({ here: "local", places: [VPS] }), bots: async () => [], ...vaultCopy } });

  it.each([["without the desktop app", null], ["when the person has no other place of their own", { places: async () => ({ here: null, places: [] }) }]])("is not offered %s", async (_, bridge) => {
    if (bridge) desktop(bridge);
    await open(SHARED_LOGIN);
    await settled();
    expect(control("Copy to…")).toBeUndefined();
  });

  it("copies only the items the person picks, for the bots there they choose, none by default", async () => {
    const run = vi.fn(async () => ({ kept: [{ kind: "login", label: "example.org" }], failed: [] }));
    desktop({ run, bots: async (place: string) => (place === VPS.key ? [{ id: "moss", name: "Moss" }, { id: "basil", name: "Basil" }] : []) });
    vault.secrets = [secretNamed("s1", "Shop key")];
    await open(SHARED_LOGIN);
    await press("Copy to…");
    const moss = await choice("checkbox", "Moss");
    expect([isChosen(moss), control("Copy")!.disabled]).toEqual([false, true]);
    pick(await choice("checkbox", "example.orgteam"));
    pick(moss);
    await press("Copy");
    await says("Copied 1 to Ubuntu VPS.");
    expect(run).toHaveBeenCalledWith({ dest: VPS.key, logins: ["l2"], secrets: [], secretLabels: [], onePassword: false, bots: ["moss"] });
  });

  it("shows a refusal as one plain sentence and offers Try again", async () => {
    desktop({ run: async () => ({ kept: [], failed: [{ kind: "login", label: "example.org", error: REFUSED }] }) });
    await open(SHARED_LOGIN);
    await press("Copy to…");
    pick(await choice("checkbox", "example.orgteam"));
    await press("Copy");
    await says(REFUSED);
    expect(control("Try again")!.disabled).toBe(false);
  });
});
