import { rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { BOT_SHARING_ENABLED, widensAccess } from "../../packages/shared/bot-sharing.ts";
import { DATA_DIR } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import type { RequestAuth } from "./request-auth.ts";
import { createTeamRoutes, type TeamRouteDeps } from "./routes/teams.ts";
import { PASS, type RouteContext } from "./routes/table.ts";
import { Store } from "./store.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const BOB = "bob@acme.test";

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));
afterEach(() => { delete process.env.DUSK_BOT_SHARING; });

describe("the bot sharing flag", () => {
  it("ships off", () => {
    expect(BOT_SHARING_ENABLED).toBe(false);
  });

  it("counts a wider audience as sharing and taking access away as not", () => {
    const none = { everyone: "none" as const, people: {} };
    expect(widensAccess(none, { everyone: "chat", people: {} })).toBe(true);
    expect(widensAccess(none, { everyone: "none", people: { [BOB]: "view" } })).toBe(true);
    expect(widensAccess({ everyone: "none", people: { [BOB]: "view" } }, { everyone: "none", people: { [BOB]: "edit" } })).toBe(true);
    expect(widensAccess({ everyone: "chat", people: { [BOB]: "edit" } }, { everyone: "view", people: {} })).toBe(false);
    expect(widensAccess(none, none)).toBe(false);
  });
});

function call(handler: (ctx: RouteContext) => Promise<unknown> | unknown, method: string, path: string, body: unknown) {
  const sent: Array<{ status: number; body: any }> = [];
  const ctx = {
    req: { headers: {} } as unknown as IncomingMessage,
    res: {} as ServerResponse,
    url: new URL(`http://localhost${path}`),
    path,
    method,
    auth: { kind: "loopback", scopes: ["admin"] } as RequestAuth,
    json: ((_res: ServerResponse, status: number, response: unknown) => { sent.push({ status, body: response }); }) as RouteContext["json"],
    readBody: (async () => body) as RouteContext["readBody"],
  } as RouteContext;
  return Promise.resolve(handler(ctx)).then((out) => { expect(out).not.toBe(PASS); expect(sent).toHaveLength(1); return sent[0]!; });
}

describe("POST /api/teams/export with sharing off", () => {
  const handler = () => createTeamRoutes({
    store: new Store(() => sonnet), routines: () => null, authorName: () => "Ada",
  } as unknown as TeamRouteDeps);
  const preset = { format: "package", version: 2, kind: "library", presetName: "Support agent", dryRun: true };

  it("refuses a preset share, preview included", async () => {
    const refused = await call(handler(), "POST", "/api/teams/export", preset);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("bot_sharing_off");
  });
});
