import { createElement, type ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { expect, vi } from "vite-plus/test";

import { forgetOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { BotEditorStore, initialState, type AppState, type Bot } from "@/state/store";
import type { LoginSummary, OnePasswordStatus } from "../../../../../../packages/shared/logins";
import type { SavedSecretSummary } from "../../../../../../packages/shared/saved-secrets";
import type { VaultContact } from "../../../../../../packages/shared/vault-contacts";
import { until } from "@/components/organisms/skills/testing/skills-screen";

export const loginNamed = (id: string, site: string, change: Partial<LoginSummary> = {}): LoginSummary =>
  ({ id, site, hosts: [site], exactHost: false, username: "team", hasTotp: false, source: "settings", bots: "all", createdAt: 1, ...change });
export const secretNamed = (id: string, label: string, change: Partial<SavedSecretSummary> = {}): SavedSecretSummary =>
  ({ id, label, bots: ["pepper"], createdAt: 1, updatedAt: 1, ...change });
export const contactNamed = (id: string, name: string, change: Partial<VaultContact> = {}): VaultContact =>
  ({ id, name, relation: "", emails: [], phones: [], addresses: [], updatedAt: 1, ...change });

interface Vault {
  logins: LoginSummary[];
  secrets: SavedSecretSummary[];
  contacts: VaultContact[];
  onePassword: OnePasswordStatus;
  onePasswordLogins: LoginSummary[];
  refused: Record<string, string>;
  scopes: string[];
}
export interface Sent { to: string; body: any }

export let vault: Vault;
export let sent: Sent[];
let held: Promise<void> | null, heldFrom: string;
export const reads = () => sent.filter(({ to }) => /^GET .api.(logins|saved-secrets|vault)/.test(to)).map(({ to }) => to.slice(4)).sort();
export const writes = () => sent.filter(({ to }) => !to.startsWith("GET "));
export function hold(from = "/api/"): () => void {
  let release = () => {};
  heldFrom = from;
  held = new Promise((done) => { release = () => { held = null; done(); }; });
  return release;
}

function answer(method: string, path: string, body: any): object {
  const id = path.split("/").at(-1)!;
  if (path === "/api/auth/session") return { kind: "session", id: "s1", scopes: vault.scopes };
  if (path === "/api/logins/1password" && method === "POST") vault.onePassword = { connected: true, vaults: [{ id: "v1", title: "Shared", items: 1, bots: "all" }], items: 1 };
  else if (path === "/api/logins/1password" && method === "DELETE") vault.onePassword = { connected: false };
  else if (path.startsWith("/api/logins/1password/vaults/")) {
    vault.onePassword = { ...vault.onePassword, vaults: vault.onePassword.vaults!.map((one) => (one.id === id ? { ...one, bots: body.bots } : one)) };
    vault.onePasswordLogins = vault.onePasswordLogins.map((login) => ({ ...login, bots: body.bots }));
  } else if (path === "/api/logins" && method === "POST") vault.logins = [...vault.logins, loginNamed("new", body.site, { username: body.username, bots: body.bots })];
  else if (path.startsWith("/api/logins/") && method === "DELETE") vault.logins = vault.logins.filter((one) => one.id !== id);
  else if (path.startsWith("/api/saved-secrets/")) vault.secrets = vault.secrets.filter((one) => one.id !== id);
  else if (path === "/api/vault/contacts" && method === "POST") vault.contacts = [...vault.contacts, { ...body, id: "new", updatedAt: 2 }];
  else if (path.startsWith("/api/vault/contacts/")) vault.contacts = method === "DELETE" ? vault.contacts.filter((one) => one.id !== id) : vault.contacts.map((one) => (one.id === id ? { ...one, ...body } : one));
  if (path === "/api/logins" && method === "GET") return { logins: [...vault.logins, ...(vault.onePassword.connected ? vault.onePasswordLogins : [])], onePassword: vault.onePassword };
  if (path === "/api/saved-secrets") return { secrets: vault.secrets };
  if (path === "/api/vault/contacts") return { contacts: vault.contacts };
  return {};
}

let root: Root;
export function openVault(): void {
  vault = { logins: [], secrets: [], contacts: [], onePassword: { connected: false }, onePasswordLogins: [], refused: {}, scopes: ["admin"] };
  sent = [];
  held = null;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), "http://app"), to = `${init?.method ?? "GET"} ${pathname}`;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    sent.push({ to, body });
    if (pathname !== "/api/auth/session" && pathname.startsWith(heldFrom)) await held;
    const why = vault.refused[to];
    return Response.json(why ? { error: why } : answer(init?.method ?? "GET", pathname, body), { status: why ? 409 : 200 });
  });
  forgetOwnerOrAdmin();
  root = createRoot(document.body.appendChild(document.createElement("div")));
}
export async function leaveVault(): Promise<void> {
  flushSync(() => root.unmount());
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull(), { timeout: 2000, interval: 10 });
  document.body.replaceChildren();
  vi.unstubAllGlobals();
}

const bots = [{ id: "pepper", name: "Pepper" }, { id: "quill", name: "Quill" }] as Bot[];
export function show(...Screens: ComponentType[]): void {
  const value = { state: { ...initialState, bots } as AppState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: Screens.map((Screen, at) => createElement(Screen, { key: at })) })));
}
export const close = () => flushSync(() => root.render(null));

export const field = (name: string) => until(() => [...document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)].find((one) => !one.closest("[inert], [data-leaving]")));
export const row = (words: string) => [...document.querySelectorAll<HTMLElement>("li")].find((one) => one.textContent!.includes(words));
