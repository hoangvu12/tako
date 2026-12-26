import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { antigravityAccount, clearAntigravityAccountCache } from "./antigravity-account.ts";

let home: string;
let path: string;
const credentials = { token: { access_token: "synthetic-access", refresh_token: "synthetic-refresh", expiry: "2099-01-01T00:00:00Z" } };
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "tako-google-identity-"));
  path = join(home, "antigravity-oauth-token");
  await writeFile(path, JSON.stringify(credentials));
});
afterEach(async () => { vi.unstubAllGlobals(); vi.restoreAllMocks(); await rm(home, { recursive: true, force: true }); });

it("returns only Google's email, pins destinations, caches and coalesces lookups without changing credentials", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ email: "one@example.test", other: "private" }));
  vi.stubGlobal("fetch", fetcher);
  const results = await Promise.all([antigravityAccount(path), antigravityAccount(path)]);
  expect(results).toEqual([{ email: "one@example.test", method: "login" }, { email: "one@example.test", method: "login" }]);
  expect(await antigravityAccount(path)).toEqual(results[0]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe("https://www.googleapis.com/oauth2/v3/userinfo");
  expect(fetcher.mock.calls[0][1].redirect).toBe("error");
  expect(fetcher.mock.calls[0][1].headers).toEqual({ Authorization: "Bearer synthetic-access" });
  expect(await readFile(path, "utf8")).toBe(JSON.stringify(credentials));
});

it("invalidates identity on account replacement, keeps profiles separate and clears missing tokens", async () => {
  const fetcher = vi.fn().mockImplementation(async () => Response.json({ email: `account${fetcher.mock.calls.length}@example.test` }));
  vi.stubGlobal("fetch", fetcher);
  expect((await antigravityAccount(path))?.email).toBe("account1@example.test");
  await writeFile(path, JSON.stringify({ token: { ...credentials.token, access_token: "another" } }));
  expect((await antigravityAccount(path))?.email).toBe("account2@example.test");
  const other = join(home, "other.json");
  await writeFile(other, JSON.stringify(credentials));
  expect((await antigravityAccount(other))?.email).toBe("account3@example.test");
  await rm(path);
  expect(await antigravityAccount(path)).toBeUndefined();
});

it.each(["{}", "null", "broken", JSON.stringify({ token: { ...credentials.token, access_token: 12, refresh_token: 12 } }), "x".repeat(1024 * 1024 + 1)])("ignores unavailable or malformed credentials without a network request (%#)", async (raw) => {
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  await writeFile(path, raw);
  expect(await antigravityAccount(path)).toBeUndefined();
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(["offline", "denied", "bad-email"])("keeps lookup failure nonfatal and avoids repeated requests: %s", async (mode) => {
  const fetcher = vi.fn().mockImplementation(async () => {
    if (mode === "offline") throw new Error("synthetic secret must not leak");
    if (mode === "denied") return new Response("private response", { status: 401 });
    return Response.json({ email: "not an email" });
  });
  vi.stubGlobal("fetch", fetcher);
  expect(await antigravityAccount(path)).toBeUndefined();
  const calls = fetcher.mock.calls.length;
  expect(await antigravityAccount(path)).toBeUndefined();
  expect(fetcher).toHaveBeenCalledTimes(calls);
});

it("resolves display email directly from Antigravity CLI 1.5 antigravity-oauth-token, skips expired tokens, and clears cache", async () => {
  const cliPath = join(home, "antigravity-oauth-token");
  await writeFile(cliPath, JSON.stringify({
    token: { access_token: "cli-access", refresh_token: "cli-refresh", expiry: "2099-01-01T00:00:00Z" },
  }));
  const fetcher = vi.fn().mockImplementation(async () => Response.json({ email: "cli@example.test" }));
  vi.stubGlobal("fetch", fetcher);
  expect(await antigravityAccount(cliPath)).toEqual({ email: "cli@example.test", method: "login" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe("https://www.googleapis.com/oauth2/v3/userinfo");
  expect(fetcher.mock.calls[0][1].headers).toEqual({ Authorization: "Bearer cli-access" });

  clearAntigravityAccountCache(cliPath);
  expect(await antigravityAccount(cliPath)).toEqual({ email: "cli@example.test", method: "login" });
  expect(fetcher).toHaveBeenCalledTimes(2);

  fetcher.mockReset();
  await writeFile(cliPath, JSON.stringify({
    token: { access_token: "expired-access", expiry: "2020-01-01T00:00:00Z" },
  }));
  expect(await antigravityAccount(cliPath)).toBeUndefined();
  expect(fetcher).not.toHaveBeenCalled();
});

it("reads id_token_email from antigravity-oauth-token even after the access token expires, without network requests", async () => {
  const cliPath = join(home, "antigravity-oauth-token");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);

  await writeFile(cliPath, JSON.stringify({
    token: { access_token: "expired-access", refresh_token: "cli-refresh", expiry: "2020-01-01T00:00:00Z" },
    auth_method: "consumer",
    id_token_email: "stored@example.test",
  }));
  expect(await antigravityAccount(cliPath)).toEqual({ email: "stored@example.test", method: "login" });
  expect(fetcher).not.toHaveBeenCalled();

  await writeFile(cliPath, JSON.stringify({
    token: { access_token: "expired-access", refresh_token: "cli-refresh", expiry: "2020-01-01T00:00:00Z" },
    id_token_email: "not an email",
  }));
  expect(await antigravityAccount(cliPath)).toBeUndefined();
  expect(fetcher).not.toHaveBeenCalled();

  await writeFile(cliPath, JSON.stringify({ id_token_email: "stray@example.test" }));
  expect(await antigravityAccount(cliPath)).toBeUndefined();
  expect(fetcher).not.toHaveBeenCalled();
});
