// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale, t } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { forgetOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { lastSeen, minutesLeft } from "../lib/pairing-time";
import { ServerPairingCard } from "./ServerPairingCard";

const laptop = { id: "sess-laptop", label: "Studio laptop", scopes: ["admin", "client"], lastSeenAt: Date.now() - 8 * 60_000, expiresAt: Date.now() + 86_400_000 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let root: Root;
let container: HTMLDivElement;
let asked: string[];

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  forgetOwnerOrAdmin();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("location", { origin: "http://127.0.0.1:8799" });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function show(server: { session?: object; offer?: object; publicUrl?: string; signOut?: () => Response }) {
  let sessions = [laptop];
  asked = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/auth/session") return json(server.session ?? { kind: "loopback" });
    if (path === "/api/auth/sessions") return json({ sessions, current: null });
    if (path === "/api/auth/pairing") return json(init?.method === "POST" ? server.offer : { pairings: [], publicUrl: server.publicUrl ?? null });
    if (path === "/api/auth/sessions/sess-laptop" && init?.method === "DELETE") {
      const answer = server.signOut!();
      if (answer.status < 500) sessions = [];
      return answer;
    }
    throw new Error(`Unexpected fixture request: ${path}`);
  }));
  await act(async () => { root.render(createElement(ServerPairingCard)); });
  await vi.waitFor(() => expect(container.textContent).not.toBe(""));
  await act(settled);
}
const settled = () => new Promise((done) => setTimeout(done, 80));
const button = (name: string) => [...container.querySelectorAll("button")].find((entry) => entry.textContent === name);
const press = (name: string) => act(async () => { button(name)!.click(); await settled(); });

it("counts down whole minutes and describes when a device was last seen", () => {
  expect(minutesLeft(60_000 * 5 + 1, 0)).toBe(6);
  expect(minutesLeft(60_000 * 5, 0)).toBe(5);
  expect(minutesLeft(0, 1)).toBe(0);
  expect(lastSeen(1_000, 30_000)).toBe("Just now");
  expect(lastSeen(0, 3 * 60_000)).toBe("3 min ago");
  expect(lastSeen(0, 5 * 3_600_000)).toBe("5 h ago");
  expect(lastSeen(0, 3 * 86_400_000)).toBe("3 d ago");
});

it("shows a chat-only session neither a code nor who is signed in", async () => {
  await show({ session: { kind: "session", id: "s", label: "Staff laptop", scopes: ["client"], expiresAt: Date.now() + 60_000 } });
  expect(button(t("settings.simple.computer.createCode"))).toBeUndefined();
  expect(container.textContent).not.toContain("Studio laptop");
});

const code = "ABCD-EFGH-JKLM";
const offer = { id: "p", code, expiresAt: Date.now() + 60_000 };
const copyLink = async () => {
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await press("Copy link");
  return writeText.mock.lastCall?.[0];
};

it("promises only a browser on this computer when nothing else can open the server", async () => {
  await show({ offer });
  expect(container.textContent).toContain("Use your bots in a browser on this computer.");
  expect(container.textContent).not.toContain("another computer");
  await press("Create code");
  expect(container.textContent).toContain(code);
  expect(container.textContent).toContain("Open the link in a browser on this computer.");
  expect(container.textContent).not.toContain("other device");
  expect(await copyLink()).toBe(`http://127.0.0.1:8799/pair#code=${code}`);
});

it("offers other computers when the server has a public address, also seen from the server itself", async () => {
  await show({ offer, publicUrl: "https://bots.example.com" });
  expect(container.textContent).toContain("Use your bots from another computer or a browser.");
  await press("Create code");
  expect(container.textContent).toContain("Type it on the other device.");
  expect(await copyLink()).toBe(`https://bots.example.com/pair#code=${code}`);
});

it("offers other computers when the page itself was opened from one", async () => {
  vi.stubGlobal("location", { origin: "https://box.tailnet.example" });
  await show({ offer });
  await press("Create code");
  expect(container.textContent).toContain("Type it on the other device.");
  expect(await copyLink()).toBe(`https://box.tailnet.example/pair#code=${code}`);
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

const close = () => act(async () => root.render(null));
const openAgain = () => act(async () => root.render(createElement(ServerPairingCard)));

it("opened again, shows who is signed in at once and asks nothing", async () => {
  await show({});
  const before = asked.length;
  await close();
  await openAgain();
  expect(container.textContent).toContain("Studio laptop");
  await act(settled);
  expect(asked.slice(before)).toEqual([]);
});

it("asks again once a browser signed in or out while it was closed", async () => {
  await show({});
  await close();
  const before = asked.length;
  await act(async () => { publishLiveFrame({ kind: "list.changed", list: "sign-ins" }); await settled(); });
  expect(asked.slice(before), "nobody looks at it").toEqual([]);
  await openAgain();
  await act(settled);
  expect(asked.slice(before)).toEqual(["GET /api/auth/sessions"]);
});

it("never keeps a code: opened again there is none, until the person makes one", async () => {
  await show({ offer });
  await press("Create code");
  expect(container.textContent).toContain(code);
  await close();
  await openAgain();
  expect(container.textContent).not.toContain(code);
  expect(button("Create code")).toBeDefined();
});

it("makes a code only once the person at this computer has confirmed it is them", async () => {
  await show({ offer });
  let isConfirmed = false;
  vi.stubGlobal("takoDesktop", { requireUserPresence: async () => isConfirmed });
  await press("Create code");
  expect(asked).not.toContain("POST /api/auth/pairing");
  expect(container.textContent).not.toContain(code);
  isConfirmed = true;
  await press("Create code");
  expect(container.textContent).toContain(code);
});
