import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { createComposioConnectApps } from "./composio-connect-apps.ts";
import { COMPOSIO_CONNECT_URL, createComposioConnectRoutes, type AppConnection } from "./composio-connect.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function apps(answers: Record<string, AppConnection>, options: { signedIn?: boolean; now?: () => number } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "dusk-connect-apps-"));
  dirs.push(dataDir);
  const asked: string[] = [];
  const servers: Record<string, unknown> = { "composio-connect": { type: "http", url: COMPOSIO_CONNECT_URL, enabled: true } };
  const connect = createComposioConnectApps({ dataDir, servers: () => servers, signedIn: () => options.signedIn ?? true, now: options.now,
    withToken: async (_name, server) => ({ type: "http", url: server.url } as never),
    manage: async (_spec, slug, _signal, action) => { asked.push(`${action}:${slug}`); return answers[`${action}:${slug}`] ?? { status: "none" }; } });
  return { connect, asked, servers };
}

describe("apps connected through Composio Connect", () => {
  it("lists the apps the apps page connected, and drops one it saw removed", async () => {
    const { connect, servers } = apps({ "list:gmail": { status: "connected" }, "list:github": { status: "waiting" } });
    const answers: Record<string, AppConnection> = { "list:gmail": { status: "connected" }, "add:github": { status: "started", url: "https://connect.composio.dev/link/lk_5" }, "list:figma": { status: "none" } };
    const routes = createComposioConnectRoutes({ servers: () => servers, signedIn: () => true, withToken: async (_name, server) => ({ type: "http", url: server.url } as never),
      manage: async (_spec, slug, _signal, action) => answers[`${action}:${slug}`] ?? { status: "none" }, noted: (slug, status) => connect.noted(slug, status) });
    for (const [method, slug] of [["GET", "gmail"], ["POST", "github"], ["GET", "figma"]] as const) {
      await routes({ method, path: `/api/connectors/composio-connect/apps/${slug}`, res: {}, json: () => {} } as never);
    }
    expect(await connect.connectedSlugs()).toEqual(["gmail"]);
  });

  it("is empty while Composio Connect is not signed in", async () => {
    const { connect, asked } = apps({ "list:gmail": { status: "connected" } }, { signedIn: false });
    connect.noted("gmail", "connected");
    expect(await connect.connectedSlugs()).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("asks Composio once for every device's connected list in a short while, and again once an app is connected", async () => {
    let at = 0;
    const answers: Record<string, AppConnection> = { "list:gmail": { status: "connected" } };
    const { connect, asked } = apps(answers, { now: () => at });
    connect.noted("gmail", "connected");
    expect(await Promise.all([connect.connectedSlugs(), connect.connectedSlugs()])).toEqual([["gmail"], ["gmail"]]);
    expect(asked).toEqual(["list:gmail"]);
    at += 5_000;
    answers["list:github"] = { status: "connected" };
    connect.noted("github", "connected");
    expect(await connect.connectedSlugs()).toEqual(["gmail", "github"]);
    expect(asked).toHaveLength(3);
    expect(await connect.connectedSlugs()).toEqual(["gmail", "github"]);
    expect(asked).toHaveLength(3);
    at += 15_000;
    await connect.connectedSlugs();
    expect(asked).toHaveLength(5);
  });
});
