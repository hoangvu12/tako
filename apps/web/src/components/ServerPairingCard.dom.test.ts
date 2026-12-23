// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale, t } from "@/lib/i18n";
import { lastSeen, minutesLeft } from "../lib/pairing-time";
import { canPairDevices, ServerPairingCard } from "./ServerPairingCard";

const laptop = { id: "sess-laptop", label: "Studio laptop", scopes: ["admin", "client"], lastSeenAt: Date.now() - 8 * 60_000, expiresAt: Date.now() + 86_400_000 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  setLocale("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function show(server: { session?: object; offer?: object; signOut?: () => Response }) {
  let sessions = [laptop];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/auth/session") return json(server.session ?? { kind: "loopback" });
    if (path === "/api/auth/sessions") return json({ sessions, current: null });
    if (path === "/api/auth/pairing") return json(server.offer);
    if (path === "/api/auth/sessions/sess-laptop" && init?.method === "DELETE") {
      const answer = server.signOut!();
      if (answer.status < 500) sessions = [];
      return answer;
    }
    throw new Error(`Unexpected fixture request: ${path}`);
  }));
  await act(async () => { root.render(createElement(ServerPairingCard, { connect: "CONNECT_ROW" })); });
}
const button = (name: string) => [...container.querySelectorAll("button")].find((entry) => entry.textContent === name);
const press = (name: string) => act(async () => { button(name)!.click(); });

it("lets the owner on the box and admin sessions pair, never a chat-only one", () => {
  expect(canPairDevices({ kind: "loopback" })).toBe(true);
  expect(canPairDevices({ kind: "loopback", trust: "service" })).toBe(false);
  expect(canPairDevices({ kind: "session", id: "s", label: "Her iPad", scopes: ["admin", "client"], expiresAt: 1 })).toBe(true);
  expect(canPairDevices({ kind: "session", id: "s", label: "Staff phone", scopes: ["client"], expiresAt: 1 })).toBe(false);
  expect(canPairDevices({ kind: "unauthenticated", error: "pair" })).toBe(false);
  expect(canPairDevices(null)).toBe(false);
});

it("counts down whole minutes and describes when a device was last seen", () => {
  expect(minutesLeft(60_000 * 5 + 1, 0)).toBe(6);
  expect(minutesLeft(60_000 * 5, 0)).toBe(5);
  expect(minutesLeft(0, 1)).toBe(0);
  expect(lastSeen(1_000, 30_000)).toBe("Just now");
  expect(lastSeen(0, 3 * 60_000)).toBe("3 min ago");
  expect(lastSeen(0, 5 * 3_600_000)).toBe("5 h ago");
  expect(lastSeen(0, 3 * 86_400_000)).toBe("3 d ago");
});

it("shows a chat-only session the way to another computer, and neither a code nor who is signed in", async () => {
  await show({ session: { kind: "session", id: "s", label: "Staff laptop", scopes: ["client"], expiresAt: Date.now() + 60_000 } });
  expect(container.textContent).toContain("CONNECT_ROW");
  expect(button(t("settings.simple.computer.createCode"))).toBeUndefined();
  expect(container.textContent).not.toContain("Studio laptop");
});

it("says when a code has no public address behind it, and what to open on the other computer", async () => {
  await show({ offer: { id: "p", code: "ABCD-EFGH-JKLM", expiresAt: Date.now() + 60_000, url: null, hint: "no public address" } });
  await press(t("settings.simple.computer.createCode"));
  expect(container.textContent).toContain("ABCD-EFGH-JKLM");
  expect(container.textContent).toContain(t("settings.elsewhere.noAddress"));
  expect(container.textContent).not.toContain(t("settings.elsewhere.codeLive", { minutes: 1 }));
});

it("says only to type the code when it comes with a link", async () => {
  await show({ offer: { id: "p", code: "ABCD-EFGH-JKLM", expiresAt: Date.now() + 60_000, url: "https://bots.example.com/pair#code=ABCD-EFGH-JKLM", hint: null } });
  await press(t("settings.simple.computer.createCode"));
  expect(container.textContent).toContain(t("settings.elsewhere.codeLive", { minutes: 1 }));
  expect(container.textContent).not.toContain(t("settings.elsewhere.noAddress"));
});

it("drops a device that signed out, also one the server had already forgotten", async () => {
  await show({ signOut: () => json({ error: "no such session" }, 404) });
  expect(container.textContent).toContain("Studio laptop");
  await press("Sign out");
  expect(container.textContent).not.toContain("Studio laptop");
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it("keeps the device and says why when signing it out fails", async () => {
  await show({ signOut: () => json({ error: "Server temporarily unavailable" }, 503) });
  await press("Sign out");
  expect(container.textContent).toContain("Studio laptop");
  expect(container.textContent).toContain("Server temporarily unavailable");
});
