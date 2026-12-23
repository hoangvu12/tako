import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { removeComposioData } from "./composio-clean-up.ts";
import { McpOAuthStore } from "./mcp-oauth-store.ts";
import { parseMcpServerMutation } from "./mcp-registry.ts";

const CONNECT = "https://connect.composio.dev/mcp", LINEAR = "https://mcp.linear.app/mcp";
const linear = { type: "http", url: LINEAR, headers: { "x-team": "ours" }, enabled: true };
const local = { command: "node", args: ["server.mjs"], enabled: true };
const oldSettings = {
  language: "vi",
  composio: { apiKey: "ak_old", userId: "person", sessionId: "trs_old" },
  newBots: { composio: false },
  mcpServers: { "composio-connect": { type: "http", url: CONNECT, headers: {}, enabled: true }, linear, local },
};
const cleanSettings = { language: "vi", newBots: { composio: false }, mcpServers: { linear, local } };

let dir: string;
const path = (name: string) => join(dir, name);
const readJson = (name: string): unknown => JSON.parse(readFileSync(path(name), "utf8"));
const contents = () => Object.fromEntries(readdirSync(dir).sort().map((name) => [name, readFileSync(path(name)).toString("base64")]));

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "composio-clean-up-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function oldFolder(): void {
  for (const name of ["config.json", "config.json.last-good"]) writeFileSync(path(name), JSON.stringify(oldSettings));
  for (const name of ["composio-key-followed.json", "composio-connect-apps.json", "composio-auth-configs.json"]) writeFileSync(path(name), "{}");
  writeFileSync(path("bots.json"), JSON.stringify([{ id: "b1", composio: false, connectorTools: { gmail: ["GMAIL_FETCH_EMAILS"] } }]));
  const signIns = new McpOAuthStore(path("mcp-oauth.json"));
  signIns.put("composio-connect", { url: CONNECT, state: "signed-in", tokens: { access: "old", refresh: "old" } });
  signIns.put("linear", { url: LINEAR, state: "signed-in", tokens: { access: "at", refresh: "rt" } });
}

it("removes what Composio left and keeps everything else in the same files", () => {
  oldFolder();
  const bots = readFileSync(path("bots.json"), "utf8");
  expect(removeComposioData(dir).removedServerUrls).toEqual([CONNECT]);
  expect(readJson("config.json")).toEqual(cleanSettings);
  expect(readJson("config.json.last-good")).toEqual(cleanSettings);
  expect(readFileSync(path("bots.json"), "utf8")).toBe(bots);
  const signIns = new McpOAuthStore(path("mcp-oauth.json"));
  expect(signIns.get("composio-connect", CONNECT)).toBeUndefined();
  expect(signIns.get("linear", LINEAR)?.tokens).toEqual({ access: "at", refresh: "rt" });
  expect(readdirSync(dir).filter((name) => name.startsWith("composio"))).toEqual([]);
});

it("changes nothing at the next start, and removes what an old backup brings back", () => {
  oldFolder();
  removeComposioData(dir);
  const after = contents();
  expect(removeComposioData(dir).removedServerUrls).toEqual([]);
  expect(contents()).toEqual(after);
  writeFileSync(path("config.json"), JSON.stringify(oldSettings));
  expect(removeComposioData(dir).removedServerUrls).toEqual([CONNECT]);
  expect(readJson("config.json")).toEqual(cleanSettings);
});

it("creates nothing in a new folder and rewrites no settings that are clean or can't be read", () => {
  expect(removeComposioData(dir).removedServerUrls).toEqual([]);
  expect(readdirSync(dir)).toEqual([]);
  for (const settings of ['{"composio": {', '{"language":"vi"}']) {
    writeFileSync(path("config.json"), settings);
    removeComposioData(dir);
    expect(readFileSync(path("config.json"), "utf8")).toBe(settings);
  }
  expect(existsSync(path("mcp-oauth.json"))).toBe(false);
});

it("refuses Composio's server from an older device, by hand and in a file", () => {
  expect(parseMcpServerMutation("composio-connect", { type: "http", url: CONNECT })).toMatchObject({ ok: false, error: expect.stringContaining("Connect apps") });
  expect(parseMcpServerMutation("linear", { type: "http", url: LINEAR })).toMatchObject({ ok: true });
});
