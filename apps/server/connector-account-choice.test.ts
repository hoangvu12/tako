import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { ConnectedAccount } from "../../packages/shared/connected-apps.ts";
import { changeDefaultKeepingBots, type DefaultAccountDeps } from "./app-default-account.ts";
import { createAccountChoiceRoutes, keepDefaultAccount, readAccountChoices, setAccountChoice } from "./connector-account-choice.ts";
import { PASS } from "./routes/table.ts";

const dirs: string[] = [];
const fresh = () => { const dir = mkdtempSync(join(tmpdir(), "dusk-accounts-")); dirs.push(dir); return dir; };
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("account choices", () => {
  const account = (id: string, app = "gmail"): ConnectedAccount => ({ id, app, label: id, way: "sign-in", connectedAt: 1 });
  const holding = (given: Partial<DefaultAccountDeps>): DefaultAccountDeps => ({ bots: () => [], accounts: async () => [], servers: () => ({}), ...given });
  const routesOf = (dir: string) => createAccountChoiceRoutes({ dir, setDefault: (choice) => changeDefaultKeepingBots(choice, holding({}), dir) });

  it("clearing a bot's pick leaves the app's default", () => {
    const dir = fresh();
    setAccountChoice({ slug: "gmail", accountId: "ca_work" }, dir);
    setAccountChoice({ slug: "gmail", accountId: "ca_home", botId: "nova" }, dir);
    expect(readAccountChoices(dir)).toEqual({ defaults: { gmail: "ca_work" }, bots: { nova: { gmail: "ca_home" } } });
    setAccountChoice({ slug: "gmail", accountId: null, botId: "nova" }, dir);
    expect(readAccountChoices(dir)).toEqual({ defaults: { gmail: "ca_work" }, bots: {} });
  });

  it("makes the first account connected the default, in place of one that is gone, and leaves it when a second one comes", () => {
    const dir = fresh();
    setAccountChoice({ slug: "gmail", accountId: "ca_before" }, dir);
    for (const app of ["gmail", "googlecalendar"]) keepDefaultAccount(app, [account("one"), account("events", "googlecalendar")], dir);
    expect(readAccountChoices(dir).defaults).toEqual({ gmail: "one", googlecalendar: "events" });
    keepDefaultAccount("gmail", [account("one"), account("two")], dir);
    expect(readAccountChoices(dir).defaults).toEqual({ gmail: "one", googlecalendar: "events" });
  });

  it("drops a default that is gone when several accounts are left, so nobody's mail goes out from a guessed one", () => {
    const dir = fresh();
    setAccountChoice({ slug: "gmail", accountId: "one" }, dir);
    keepDefaultAccount("gmail", [account("two"), account("three")], dir);
    expect(readAccountChoices(dir).defaults).toEqual({});
  });

  it("keeps a bot's pick of an account that is gone, and a default that is a server the person added", () => {
    const dir = fresh();
    setAccountChoice({ slug: "gmail", accountId: "gone", botId: "nova" }, dir);
    setAccountChoice({ slug: "gmail", accountId: "mcp-gmail" }, dir);
    keepDefaultAccount("gmail", [account("one")], dir);
    expect(readAccountChoices(dir)).toEqual({ defaults: { gmail: "mcp-gmail" }, bots: { nova: { gmail: "gone" } } });
  });

  describe("a new default", () => {
    const bots = () => [{ id: "nova" }, { id: "quill" }];

    it("goes to new bots only: one that followed the default before keeps that account, one with a pick keeps its pick", async () => {
      const dir = fresh();
      setAccountChoice({ slug: "gmail", accountId: "one" }, dir);
      setAccountChoice({ slug: "gmail", accountId: "three", botId: "quill" }, dir);
      await changeDefaultKeepingBots({ slug: "gmail", accountId: "two" }, holding({ bots, accounts: async () => [account("one"), account("two"), account("three")] }), dir);
      expect(readAccountChoices(dir)).toEqual({ defaults: { gmail: "two" }, bots: { nova: { gmail: "one" }, quill: { gmail: "three" } } });
    });

    it("takes every bot along when the account before is disconnected", async () => {
      const dir = fresh();
      setAccountChoice({ slug: "gmail", accountId: "one" }, dir);
      await changeDefaultKeepingBots({ slug: "gmail", accountId: "two" }, holding({ bots, accounts: async () => [account("two"), account("three")] }), dir);
      expect(readAccountChoices(dir)).toEqual({ defaults: { gmail: "two" }, bots: {} });
    });

    it("keeps a bot on an app's own server it used without anyone picking it", async () => {
      const dir = fresh();
      const linear = { type: "http", url: "https://mcp.linear.app/mcp" };
      await changeDefaultKeepingBots({ slug: "mcp-linear", accountId: "linear-2" }, holding({ bots, servers: () => ({ linear, "linear-2": linear }) }), dir);
      expect(readAccountChoices(dir)).toEqual({ defaults: { "mcp-linear": "linear-2" }, bots: { nova: { "mcp-linear": "linear" }, quill: { "mcp-linear": "linear" } } });
    });
  });

  it("answers the routes, refusing a bad body", async () => {
    const dir = fresh();
    const route = routesOf(dir);
    const answers: Array<[number, unknown]> = [];
    const ctx = (method: string, path: string, body?: unknown) => ({
      method, path, res: {} as never, req: {} as never, url: new URL(`http://x${path}`), auth: {} as never,
      json: ((_res: unknown, status: number, value: unknown) => { answers.push([status, value]); }) as never,
      readBody: (async () => body) as never,
    });
    await route(ctx("PUT", "/api/connectors/gmail/account-choice", { accountId: "ca_work" }));
    await route(ctx("PUT", "/api/connectors/gmail/account-choice", { accountId: "bad id!" }));
    await route(ctx("GET", "/api/connectors/account-choices"));
    expect(answers.map(([status]) => status)).toEqual([200, 400, 200]);
    expect(answers[2]![1]).toEqual({ defaults: { gmail: "ca_work" }, bots: {} });
    expect(await route(ctx("DELETE", "/api/connectors/gmail/account-choice"))).toBe(PASS);
  });

  it("keeps a choice for an app whose slug starts with an underscore, beside the others", async () => {
    const dir = fresh();
    const statuses: number[] = [];
    const put = (path: string, body: unknown) => routesOf(dir)({
      method: "PUT", path, res: {} as never, req: {} as never, url: new URL(`http://x${path}`), auth: {} as never,
      json: ((_res: unknown, status: number) => { statuses.push(status); }) as never,
      readBody: (async () => body) as never,
    });
    await put("/api/connectors/gmail/account-choice", { accountId: "ca_work" });
    await put("/api/connectors/_1password/account-choice", { accountId: "ca_vault" });
    await put("/api/connectors/_1password/account-choice", { accountId: "ca_team", botId: "nova" });
    expect(statuses).toEqual([200, 200, 200]);
    expect(readAccountChoices(dir)).toEqual({ defaults: { gmail: "ca_work", _1password: "ca_vault" }, bots: { nova: { _1password: "ca_team" } } });
  });
});
