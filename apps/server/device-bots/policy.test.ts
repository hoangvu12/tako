import { describe, expect, it } from "vite-plus/test";

import { ACTION_CATALOG } from "../action-catalog/index.ts";
import { samplePath, serverRoutes } from "../testing/server-routes.ts";
import { HERE_ONLY, policyFor, FIRST_MATCHING_POLICY } from "./policy.ts";

const NAMES_ONE = new Set(["bot", "bots", "botId", "botIds", "memberIds", "threadId", "groupId", "routineId"]);
const policyRoutes = FIRST_MATCHING_POLICY.map(([route]) => route.split(" ") as [string, string]);
const samples = [...new Set([...policyRoutes.map(([, path]) => samplePath(path).replace(/\*$/, "x1")), ...ACTION_CATALOG.map((action) => samplePath(action.path))])];
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const stays = (path: string) => HERE_ONLY.find((one) => ("prefix" in one ? path.startsWith(one.prefix) : path === one.route));

describe("which Device answers a route", () => {
  const routes = serverRoutes();

  it("is decided for every route the server has", () => {
    const undecided = routes.filter(({ shown, matches }) => {
      if (stays(shown) || policyRoutes.some(([, path]) => path.endsWith("/*") && shown.startsWith(path.slice(0, path.indexOf(":"))))) return false;
      return !samples.some((path) => matches.test(path) && METHODS.some((method) => policyFor(method, path)));
    }).map(({ shown }) => shown).sort();
    expect(undecided, "with linked devices, a bot, room, chat or routine may live on another one. Give the route a policy in FIRST_MATCHING_POLICY (apps/server/device-bots/policy.ts), or list it in HERE_ONLY with the reason it stays").toEqual([]);
  });

  it("is decided on purpose for every Action that names a bot, room, chat or routine", () => {
    const local = ACTION_CATALOG.filter((action) => Object.keys(action.input.shape).some((field) => NAMES_ONE.has(field)))
      .filter((action) => !policyFor(action.method, samplePath(action.path)) && !stays(action.path)?.whyNamedIdsStayHere)
      .map((action) => `${action.method} ${action.path}`);
    expect(local, "this route takes an id that may belong to another device. Give it a policy in FIRST_MATCHING_POLICY (apps/server/device-bots/policy.ts) that says which field names the owner, or say in its HERE_ONLY entry's `whyNamedIdsStayHere` why it needs none").toEqual([]);
  });

  it("names only routes the server has", () => {
    const known = (path: string) => routes.some(({ shown, matches }) => matches.test(path) || shown.startsWith(path));
    const gone = [
      ...policyRoutes.filter(([, path]) => !known(path.endsWith("/*") ? path.slice(0, path.indexOf(":")) : samplePath(path))).map((route) => route.join(" ")),
      ...HERE_ONLY.map((one) => ("prefix" in one ? one.prefix : one.route)).filter((path) => !routes.some(({ shown }) => shown.startsWith(path))),
    ];
    expect(gone).toEqual([]);
  });
});
