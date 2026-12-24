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

  it("keeps a default that is a server the person added", () => {
    const dir = fresh();
    setAccountChoice({ slug: "gmail", accountId: "mcp-gmail" }, dir);
    keepDefaultAccount("gmail", [account("one")], dir);
    expect(readAccountChoices(dir).defaults).toEqual({ gmail: "mcp-gmail" });
  });

  describe("a new default", () => {
    const bots = () => [{ id: "nova" }, { id: "quill" }];
    const linear = { type: "http", url: "https://mcp.linear.app/mcp" };

    it("goes to new bots only: one that followed the default before keeps that account, one with a pick keeps its pick", async () => {
      const dir = fresh();
      setAccountChoice({ slug: "gmail", accountId: "one" }, dir);
      setAccountChoice({ slug: "gmail", accountId: "three", botId: "quill" }, dir);
      await changeDefaultKeepingBots({ slug: "gmail", accountId: "two" }, holding({ bots, accounts: async () => [account("one"), account("two"), account("three")] }), dir);
      expect(readAccountChoices(dir)).toEqual({ defaults: { gmail: "two" }, bots: { nova: { gmail: "one" }, quill: { gmail: "three" } } });
    });

    it.each<[string, string, Partial<DefaultAccountDeps>]>([
      ["is disconnected", "gmail", { accounts: async () => [account("two"), account("three")] }],
      ["can't be checked", "gmail", { accounts: async () => { throw new Error("Home is offline"); } }],
      ["was an app's own server that is removed", "mcp-linear", { servers: () => ({ linear, two: linear }) }],
    ])("takes every bot along when the account before %s", async (_, slug, connected) => {
      const dir = fresh();
      setAccountChoice({ slug, accountId: "one" }, dir);
      await changeDefaultKeepingBots({ slug, accountId: "two" }, holding({ bots, ...connected }), dir);
      expect(readAccountChoices(dir)).toEqual({ defaults: { [slug]: "two" }, bots: {} });
    });

    it("keeps a bot on a server the person added for the app", async () => {
      const dir = fresh();
      setAccountChoice({ slug: "gmail", accountId: "mcp-gmail" }, dir);
      await changeDefaultKeepingBots({ slug: "gmail", accountId: "two" }, holding({ bots, accounts: async () => [account("two")] }), dir);
      expect(readAccountChoices(dir)).toEqual({ defaults: { gmail: "two" }, bots: { nova: { gmail: "mcp-gmail" }, quill: { gmail: "mcp-gmail" } } });
    });

    it("keeps a bot on an app's own server it used without anyone picking it", async () => {
      const dir = fresh();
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

  it("still takes a bot's pick when sixty bots were kept on their account in nine apps", async () => {
    const dir = fresh();
    const bots = () => Array.from({ length: 60 }, (_, index) => ({ id: `bot-${index}` }));
    for (let index = 0; index < 9; index += 1) {
      const slug = `app-${index}`;
      setAccountChoice({ slug, accountId: "one" }, dir);
      await changeDefaultKeepingBots({ slug, accountId: "two" }, holding({ bots, accounts: async () => [account("one", slug), account("two", slug)] }), dir);
    }
    const answers: number[] = [];
    const path = "/api/connectors/gmail/account-choice";
    await routesOf(dir)({ method: "PUT", path, res: {} as never, req: {} as never, url: new URL(`http://x${path}`), auth: {} as never,
      json: ((_res: unknown, status: number) => { answers.push(status); }) as never, readBody: (async () => ({ accountId: "work", botId: "bot-7" })) as never });
    expect(answers).toEqual([200]);
    expect(readAccountChoices(dir).bots["bot-7"]).toMatchObject({ gmail: "work", "app-0": "one", "app-8": "one" });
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
