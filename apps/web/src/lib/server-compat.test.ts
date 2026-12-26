import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { levelHas, SERVER_API_LEVEL, SERVER_FEATURES, serverApiLevel } from "../../../../packages/shared/server-api";
import { currentServerCompat, readServerCompat, resetServerCompat, serverBehind, serverHas, whenServerHas } from "./server-compat";
import { serverBehindHint } from "./server-behind";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const server = (descriptors: Record<string, unknown>) => vi.fn(async (input: string | URL | Request) => { const path = String(input); return path in descriptors ? json(descriptors[path]) : json({ error: `no route: GET ${path}` }, 404); });

afterEach(() => resetServerCompat());

describe("the API level a server says", () => {
  it("reads capabilities.api and nothing else", () => {
    expect(serverApiLevel({ capabilities: { api: 3 } })).toBe(3);
    for (const said of [null, {}, { capabilities: {} }, { capabilities: { api: "2" } }, { capabilities: { api: 1.5 } }, { capabilities: { api: -1 } }]) {
      expect(serverApiLevel(said)).toBeNull();
    }
  });

  it("every feature needs a level this app's own server speaks", () => {
    for (const level of Object.values(SERVER_FEATURES)) expect(level).toBeLessThanOrEqual(SERVER_API_LEVEL);
    expect(levelHas(SERVER_API_LEVEL, "allowance")).toBe(true);
    expect(levelHas(0, "allowance")).toBe(false);
    expect(levelHas(null, "allowance")).toBeNull();
  });
});

describe("a page on an older server", () => {
  it("a server at this level has everything and is not behind", async () => {
    const fetch = server({ "/.well-known/tako/environment": { version: "9.9.9", capabilities: { api: SERVER_API_LEVEL } } });
    expect(await serverHas("connectorDirectory", fetch)).toBe(true);
    expect(serverBehind(currentServerCompat())).toBe(false);
  });

  it("a server that says a lower level hides the newer parts without asking for them", async () => {
    const fetch = server({ "/.well-known/tako/environment": { version: "1.0.0", capabilities: { api: 0 } } });
    await readServerCompat(fetch);
    const read = vi.fn(async () => ({ apps: [] }));
    expect(await whenServerHas("connectorDirectory", read)).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(serverBehind(currentServerCompat())).toBe(true);
  });

  it("an unreachable descriptor hides nothing up front", async () => {
    const fetch = vi.fn(async () => { throw new TypeError("offline"); });
    expect(await readServerCompat(fetch as typeof globalThis.fetch)).toEqual({ level: null, version: null });
    expect(await serverHas("allowance")).toBe(true);
  });
});

describe("the update hint", () => {
  it("offers the server's own update command, and says nothing where the app updates it", () => {
    const copy = vi.fn();
    const hint = serverBehindHint({ current: "0.1.141", install: "npm", available: true, command: "tako update" }, copy);
    hint!.action!.onClick();
    expect(copy).toHaveBeenCalledWith("tako update");
    expect(serverBehindHint({ current: "1", install: "unknown", available: false }, copy)?.action).toBeUndefined();
    expect(serverBehindHint(null, copy)?.text).toBeTruthy();
    expect(serverBehindHint({ current: "1", install: "desktop", available: false }, copy)).toBeNull();
  });
});
