import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { launchVerificationServer, type VerificationServer } from "../../scripts/control-tako.ts";

// The fixture server's HOME is its own disposable data folder, so the files planted here are the only ones it can find.
const SENTINEL = "SENTINEL-e2e-credential-51c0";

it("is refused on a server that is not the desktop app's own, where any local process is the owner's loopback", async () => {
  const headless = await launchVerificationServer();
  try {
    mkdirSync(join(headless.info.dataDir, ".claude"), { recursive: true });
    writeFileSync(join(headless.info.dataDir, ".claude", "CLAUDE.md"), "Use pnpm.\n");
    for (const [method, body] of [["GET", undefined], ["POST", JSON.stringify({ instructions: true })]] as const) {
      const response = await fetch(`${headless.info.url}/api/setup-import`, {
        method, headers: { "content-type": "application/json", origin: headless.info.url }, ...(body ? { body } : {}),
      });
      expect(response.status, method).toBe(403);
    }
  } finally {
    await headless.close();
  }
});

describe("bringing in another AI tool's setup through the desktop app's own server", () => {
  let fixture: VerificationServer;
  // As the desktop app runs it: every change carries the app's owner capability.
  const owner = randomBytes(32).toString("base64url");
  const realFetch = globalThis.fetch;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, text: await response.text() };
  };
  const put = (path: string, text: string) => {
    const full = join(fixture.info.dataDir, ...path.split("/"));
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  beforeAll(async () => {
    globalThis.fetch = (input, init = {}) => realFetch(input, { ...init,
      headers: { ...Object.fromEntries(new Headers(init.headers)), "x-tako-desktop-owner": owner } });
    fixture = await launchVerificationServer({ ...process.env, TAKO_TEST_DESKTOP_OWNER_TOKEN: owner });
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await fixture?.close();
  });

  it("finds an MCP server without offering it, which is in every bot's list", async () => {
    put(".claude.json", JSON.stringify({
      oauthAccount: { accessToken: SENTINEL },
      mcpServers: { github: { type: "stdio", command: "github-mcp-of-this-test", args: [], env: { GITHUB_TOKEN: "ghp_e2e_secret" } } },
    }));
    put(".codex/auth.json", SENTINEL);
    put(".claude/.credentials.json", SENTINEL);

    const found = await api("GET", "/api/setup-import");
    expect(found.status).toBe(200);
    expect(found.text).not.toContain("github");
    const mcp = await api("GET", "/api/mcp/servers");
    expect(JSON.parse(mcp.text)).toMatchObject({ servers: [], own: [{ name: "github", source: "claudeCode" }] });
    for (const said of [found.text, mcp.text]) {
      expect(said).not.toContain(SENTINEL);
      expect(said).not.toContain("ghp_e2e_secret");
    }
  });
});
