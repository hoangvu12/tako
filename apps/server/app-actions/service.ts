import { join } from "node:path";

import type { AppActionListing, AppListing } from "../../../packages/shared/connected-apps.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { accessFor } from "./access.ts";
import { builtInCatalog, type Catalog, type CatalogApp } from "./catalog.ts";
import type { AppActions, AppRunResult } from "./contract.ts";
import { findActions } from "./find.ts";
import { askPackage, type ProcessEnd } from "./package-process.ts";
import { createPackageStore } from "./packages.ts";
import type { OffLimits, RunnerRequest } from "./runner-protocol.ts";
import { takoItself } from "./tako-itself.ts";

const ENDED = {
  stopped: { why: "unknown", message: "The action was stopped. The app may or may not have done it." },
  "too-long": { why: "unknown", message: "The app took too long to answer. It may or may not have done it." },
  crashed: { why: "unknown", message: "The action broke off. The app may or may not have done it." },
  "not-started": { why: "not-started", message: "The action couldn't be started." },
} as const;

const ACTIONS_OF = /^\/api\/connectors\/apps\/([^/]+)\/actions$/u;

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

export function createAppActions(deps: { dataDir: string; catalog?: Catalog; timeLimitMs?: number; offLimits?: () => OffLimits[] }): AppActions & { routes: RouteHandler } {
  const catalog = deps.catalog ?? builtInCatalog();
  const byId = new Map(catalog.apps.map((app) => [app.id, app]));
  const packages = createPackageStore(join(deps.dataDir, "providers", "app-packages"));
  const schemas = new Map<string, Promise<Map<string, Record<string, unknown>>>>();

  const listing = ({ id, label, about, categories, website, ways, actions }: CatalogApp): AppListing => ({ id, label, about, categories, ...(website ? { website } : {}), ways, actions });
  const appOf = (id: string): CatalogApp => {
    const app = byId.get(id);
    if (!app) throw new Error(`There is no app "${id}".`);
    return app;
  };
  const actionOf = (app: string, name: string): AppActionListing => {
    const action = catalog.actions[app]?.find((one) => one.name === name);
    if (!action) throw new Error(`${appOf(app).label} has no action "${name}".`);
    return action;
  };
  const start = (app: CatalogApp, folder: string, request: RunnerRequest, signal?: AbortSignal): Promise<ProcessEnd> =>
    askPackage(app.main, folder, request, { signal, timeLimitMs: deps.timeLimitMs, offLimits: (deps.offLimits ?? takoItself)() });
  const ask = async (app: CatalogApp, request: RunnerRequest, signal?: AbortSignal): Promise<ProcessEnd> => start(app, await packages.folder(app), request, signal);
  const failed = (end: ProcessEnd): Error => new Error(end.do === "ended" ? ENDED[end.how].message : end.do === "failed" ? end.message : "The app's package gave no answer.");

  async function readSchemas(app: CatalogApp): Promise<Map<string, Record<string, unknown>>> {
    const end = await ask(app, { do: "describe" });
    if (end.do !== "describe") throw failed(end);
    return new Map(end.actions.map((action) => [action.name, action.schema]));
  }

  return {
    apps: () => catalog.apps.map(listing),
    actions: (app) => catalog.actions[app] ?? [],
    version: (app) => byId.get(app)?.version,
    signInSpec(id) {
      const app = byId.get(id);
      return app?.signIn && { package: app.package, ...app.signIn };
    },
    accessFor: (app, credentials) => accessFor(appOf(app), credentials),
    find: (words, apps) => findActions(catalog, words, apps),

    async describe(id, action) {
      const app = appOf(id);
      actionOf(id, action);
      const reading = schemas.get(id) ?? readSchemas(app);
      schemas.set(id, reading);
      reading.catch(() => schemas.delete(id));
      return (await reading).get(action)!;
    },

    async choices({ app, action, access, input, field, search, signal, beforeStart }) {
      actionOf(app, action);
      const folder = await packages.folder(appOf(app));
      beforeStart?.();
      const end = await start(appOf(app), folder, { do: "choices", action, access, input, field, search }, signal);
      if (end.do !== "choices") throw failed(end);
      return end.choices;
    },

    async check(app, access, signal) {
      const end = await ask(appOf(app), { do: "check", access }, signal);
      if (end.do === "check") return end.ok ? { ok: true, ...(end.identity ? { identity: end.identity } : {}) } : { ok: false, message: end.message };
      return { ok: false, message: failed(end).message };
    },

    async run(run): Promise<AppRunResult> {
      const files = run.files.map((file) => ({ ref: file.ref, name: file.name, base64: Buffer.from(file.bytes).toString("base64") }));
      let app: CatalogApp, action: AppActionListing, folder: string;
      try {
        app = appOf(run.app);
        action = actionOf(run.app, run.action);
        folder = await packages.folder(app);
        run.signal?.throwIfAborted();
        run.beforeStart?.();
      } catch (error) {
        return { ok: false, why: "not-started", message: messageOf(error) };
      }
      const end = await start(app, folder, { do: "run", action: action.name, raw: action.raw === true, access: run.access, input: run.input, files }, run.signal);
      if (end.do === "run") return { ok: true, output: end.output, files: end.files.map((file) => ({ ref: file.ref, name: file.name, bytes: Buffer.from(file.base64, "base64") })) };
      if (end.do === "failed") return { ok: false, why: end.why, message: end.message, ...(end.status === undefined ? {} : { status: end.status }) };
      return { ok: false, ...ENDED[end.do === "ended" ? end.how : "crashed"] };
    },

    routes: async ({ res, path, method, json }) => {
      if (path === "/api/connectors/apps" && method === "GET") return json(res, 200, catalog.apps.map(listing));
      const id = method === "GET" ? ACTIONS_OF.exec(path)?.[1] : undefined;
      if (!id) return PASS;
      const actions = catalog.actions[decodeURIComponent(id)];
      return actions ? json(res, 200, actions) : json(res, 404, { error: "There is no such app." });
    },
  };
}
