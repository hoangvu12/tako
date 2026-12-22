import { describe, expect, it } from "vite-plus/test";

import { ACTION_CATALOG } from "../action-catalog/index.ts";
import { prefixesWithoutRoutes, routesIn, samplePath, serverSources, unreadableMethodChecks } from "../testing/server-routes.ts";
import { ANSWERED_WHERE_ASKED } from "./answered-where-asked.ts";
import { FIRST_MATCHING_POLICY, policyFor } from "./policy.ts";

const NAMES_ONE = new Set(["bot", "bots", "botId", "botIds", "memberIds", "threadId", "groupId", "routineId"]);
const BOT_TOOLS_OR_TESTS = /^\/api\/(internal|testing)\//;
const policyRoutes = FIRST_MATCHING_POLICY.map(([route]) => route.split(" ") as [string, string]);
const below = (path: string) => path.slice(0, path.indexOf(":"));
const samples = [...new Set([...policyRoutes.map(([, path]) => samplePath(path).replace(/\*$/, "x1")), ...ACTION_CATALOG.map((action) => samplePath(action.path))])];
const stayers = new Map(ANSWERED_WHERE_ASKED.flatMap((entry) => entry.routes.map((route) => [route, entry] as const)));

describe("which Device answers a route", () => {
  const sources = serverSources();
  const routes = routesIn(sources).filter(({ shown }) => !BOT_TOOLS_OR_TESTS.test(shown));
  const hasPolicy = (method: string, { shown, matches }: (typeof routes)[number]) =>
    policyRoutes.some(([policyMethod, path]) => (policyMethod === method || policyMethod === "*") && path.endsWith("/*") && shown.startsWith(below(path)))
    || samples.some((path) => matches.test(path) && policyFor(method, path));

  it("is decided for every method of every public route the server has", () => {
    const undecided = routes.flatMap((route) => route.methods.filter((method) => !stayers.has(`${method} ${route.shown}`) && !hasPolicy(method, route)).map((method) => `${method} ${route.shown}`)).sort();
    expect(undecided, "with linked devices, a bot, room, chat or routine may live on another one. Give the route a policy in FIRST_MATCHING_POLICY (apps/server/device-bots/policy.ts), or list it in ANSWERED_WHERE_ASKED (answered-where-asked.ts) under the reason it stays").toEqual([]);
  });

  it("is decided on purpose for every Action that names a bot, room, chat or routine", () => {
    const staysOnPurpose = (method: string, path: string) => routes.some(({ shown, matches }) => matches.test(path) && stayers.get(`${method} ${shown}`)?.whyNamedIdsStayHere);
    const local = ACTION_CATALOG.filter((action) => Object.keys(action.input.shape).some((field) => NAMES_ONE.has(field)))
      .filter((action) => !policyFor(action.method, samplePath(action.path)) && !staysOnPurpose(action.method, samplePath(action.path)))
      .map((action) => `${action.method} ${action.path}`);
    expect(local, "this route takes an id that may belong to another device. Give it a policy in FIRST_MATCHING_POLICY (apps/server/device-bots/policy.ts) that says which field names the owner, or say in its ANSWERED_WHERE_ASKED entry's `whyNamedIdsStayHere` why it needs none").toEqual([]);
  });

  it("is read from source the scan understands in full", () => {
    expect([...unreadableMethodChecks(sources), ...prefixesWithoutRoutes(sources)], "the scan in apps/server/testing/server-routes.ts cannot tell which method or path this answers, so a route could go without a policy. Compare `method` with a literal and the path with a literal or a pattern").toEqual([]);
  });

  it("names only routes the server has", () => {
    const listed = new Set(routes.flatMap(({ shown, methods }) => methods.map((method) => `${method} ${shown}`)));
    const answers = (method: string, path: string) => routes.some(({ shown, matches, methods }) =>
      (method === "*" || methods.some((one) => one === method)) && (path.endsWith("/*") ? shown.startsWith(below(path)) : matches.test(samplePath(path))));
    expect([...policyRoutes.filter(([method, path]) => !answers(method, path)).map((route) => route.join(" ")), ...[...stayers.keys()].filter((route) => !listed.has(route))]).toEqual([]);
  });
});
