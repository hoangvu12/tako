// A real server with one full-access and one chat-only device paired from another address: both see every bot and what it
// did, only full access changes what the server keeps, and a device without a live session gets nothing.
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-dusk.ts";
import { openSse } from "./testing/sse.ts";

const CAPABILITY_KEY = "chat-only-device-fixture-capability";
const elsewhere = { "x-forwarded-for": "198.51.100.18", "x-forwarded-proto": "https" };

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
let full: Record<string, string>;
let chatOnly: Record<string, string>;
let zebra: { id: string; threadId: string };

async function api(method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${fixture.info.url}${path}`, {
    method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

async function pair(scopes: string[]): Promise<Record<string, string>> {
  const opened = await api("POST", "/api/auth/pairing", {}, { scopes });
  const paired = await api("POST", "/api/auth/pair", elsewhere, { code: opened.body.code, label: scopes.join(" and ") });
  expect(paired.status, JSON.stringify(paired.body)).toBe(200);
  return { ...elsewhere, authorization: `Bearer ${paired.body.token}` };
}

describe("a chat-only device", () => {
  beforeAll(async () => {
    fixture = await launchVerificationServer({ DUSK_TEST_INTERNAL_CAPABILITY_KEY: CAPABILITY_KEY });
    full = await pair(["admin", "client"]);
    chatOnly = await pair(["client"]);
    zebra = (await api("POST", "/api/bots", full, { name: "Payroll Zebra", section: "People" })).body.bot;
  }, 60_000);

  afterAll(() => fixture?.close());

  it("lists the bots, sections, conversations and routines the full-access one lists", async () => {
    const task = await api("POST", `/api/bots/${zebra.id}/tasks`, full, { title: "Pay run", select: false });
    expect(task.status).toBe(201);
    const routine = await api("POST", "/api/routines", full, {
      name: "Payslips", botId: zebra.id, prompt: "Prepare payslips.", enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 86_400_000 },
    });
    expect(routine.status, JSON.stringify(routine.body)).toBe(201);

    const seenBy = async (device: Record<string, string>) => {
      const { bots, sections } = (await api("GET", "/api/bots?messages=0", device)).body;
      const { routines } = (await api("GET", "/api/routines", device)).body;
      return {
        sections, routines: routines.map((one: any) => one.id),
        bots: bots.map((bot: any) => ({ id: bot.id, name: bot.name, chats: bot.tasks.map((chat: any) => chat.title) })),
      };
    };
    const seen = await seenBy(chatOnly);
    expect(seen).toEqual(await seenBy(full));
    expect(seen.bots).toContainEqual(expect.objectContaining({ id: zebra.id, chats: expect.arrayContaining(["Pay run"]) }));
    expect(seen.routines).toContain(routine.body.routine.id);
    expect((await api("GET", `/api/threads/${zebra.threadId}/messages`, chatOnly)).status).toBe(200);
  });

  it("follows a bot's changes and designs live, and cannot rename or delete a design", async () => {
    const live = await openSse(`${fixture.info.url}/api/events`, chatOnly);
    try {
      expect((await api("PATCH", `/api/bots/${zebra.id}`, full, { color: "purple" })).status).toBe(200);
      expect((await live.until((frame) => frame.kind === "bot" && frame.bot.id === zebra.id && frame.bot.color === "purple")).bot.name).toBe("Payroll Zebra");

      const { token } = (await api("POST", "/api/testing/internal-capability", { "x-dusk-test-capability": CAPABILITY_KEY }, { botId: zebra.id, threadId: zebra.threadId })).body;
      const drawn = await api("POST", "/api/internal/designs", { authorization: `Bearer ${token}` }, { action: "draw", name: "Poster", code: `Insert("canvas", { type: "frame", name: "Front" });` });
      expect(drawn.status, JSON.stringify(drawn.body)).toBe(200);
      const design = /dsg_[0-9a-f]{8}/u.exec(drawn.body.text)![0];
      await live.until((frame) => frame.design?.id === design && frame.design.name === "Poster");

      const path = `/api/bots/${zebra.id}/designs/${design}`;
      expect((await api("PATCH", path, chatOnly, { name: "Mine" })).status).toBe(403);
      expect((await api("DELETE", path, chatOnly)).status).toBe(403);
      expect((await api("PATCH", path, full, { name: "Leaflet" })).status).toBe(200);
      await live.until((frame) => frame.design?.id === design && frame.design.name === "Leaflet");
      expect((await api("DELETE", path, full)).status).toBe(200);
      await live.until((frame) => frame.kind === "design.deleted" && frame.designId === design);
    } finally {
      live.close();
    }
  }, 60_000);

  it("gets nothing before it is paired or after it is removed", async () => {
    const removed = await pair(["client"]);
    const { id, scopes } = (await api("GET", "/api/auth/session", removed)).body;
    expect(scopes).toEqual(["client"]);
    expect((await api("DELETE", `/api/auth/sessions/${id}`, full)).status).toBe(200);

    const routes = [["GET", "/api/bots"], ["GET", `/api/threads/${zebra.threadId}/messages`], ["GET", "/api/events"], ["POST", `/api/bots/${zebra.id}/messages`]] as const;
    for (const [who, headers] of [["never paired", elsewhere], ["unknown token", { ...elsewhere, authorization: "Bearer not-a-session" }], ["removed", removed]] as const) {
      for (const [method, path] of routes) {
        expect((await api(method, path, headers, method === "POST" ? { text: "hello" } : undefined)).status, `${who}: ${method} ${path}`).toBe(401);
      }
    }
  });
});
