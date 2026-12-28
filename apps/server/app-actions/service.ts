import { join } from "node:path";

import type { AppActionListing, AppEventListing, AppListing } from "../../../packages/shared/connected-apps.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { accessFor } from "./access.ts";
import { builtInCatalog, type Catalog, type CatalogApp } from "./catalog.ts";
import type { AppActions, AppEventResult, AppRunResult } from "./contract.ts";
import { findActions, findEvents } from "./find.ts";
import { askPackage, type ProcessEnd } from "./package-process.ts";
import { createPackageStore } from "./packages.ts";
import type { RunnerRequest } from "./runner-protocol.ts";
import { signInCompanies } from "./sign-in-companies.ts";
import { offLimitsFor } from "./tako-itself.ts";

const ENDED = {
  stopped: { why: "unknown", message: "The action was stopped. The app may or may not have done it." },
  "too-long": { why: "unknown", message: "The app took too long to answer. It may or may not have done it." },
  crashed: { why: "unknown", message: "The action broke off. The app may or may not have done it." },
  "not-started": { why: "not-started", message: "The action couldn't be started." },
} as const;

const ACTIONS_OF = /^\/api\/connectors\/apps\/([^/]+)\/actions$/u;

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

export function createAppActions(deps: { dataDir: string; catalog?: Catalog; timeLimitMs?: number; offLimits?: typeof offLimitsFor }): AppActions & { routes: RouteHandler } {
  const catalog = deps.catalog ?? builtInCatalog();
  const byId = new Map(catalog.apps.map((app) => [app.id, app]));
  const companies = signInCompanies(catalog.apps);
  const packages = createPackageStore(join(deps.dataDir, "providers", "app-packages"));
  type Schemas = Record<"actions" | "events", Map<string, Record<string, unknown>>>;
  const schemas = new Map<string, Promise<Schemas>>();

  const listing = ({ id, label, about, categories, logo, website, ways, actions }: CatalogApp): AppListing => {
    const signInCompany = companies.get(id);
    return { id, label, about, categories, logo, ...(website ? { website } : {}), ways, actions, ...(signInCompany ? { signInCompany } : {}) };
  };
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
  const eventOf = (app: string, name: string): AppEventListing => {
    const event = catalog.events[app]?.find((one) => one.name === name);
    if (!event) throw new Error(`${appOf(app).label} has no event "${name}".`);
    return event;
  };
  const start = (app: CatalogApp, folder: string, request: RunnerRequest, signal?: AbortSignal): Promise<ProcessEnd> =>
    askPackage(app.main, folder, request, { signal, timeLimitMs: deps.timeLimitMs, offLimits: (deps.offLimits ?? offLimitsFor)(request.do === "event" ? "event" : "action") });
  const ask = async (app: CatalogApp, request: RunnerRequest, signal?: AbortSignal): Promise<ProcessEnd> => start(app, await packages.folder(app), request, signal);
  const failed = (end: ProcessEnd): Error => new Error(end.do === "ended" ? ENDED[end.how].message : end.do === "failed" ? end.message : "The app's package gave no answer.");

  async function readSchemas(app: CatalogApp): Promise<Schemas> {
    const end = await ask(app, { do: "describe" });
    if (end.do !== "describe") throw failed(end);
    const byName = (list: { name: string; schema: Record<string, unknown> }[]) => new Map(list.map((one) => [one.name, one.schema]));
    return { actions: byName(end.actions), events: byName(end.events) };
  }

  async function schemaOf(id: string, kind: keyof Schemas, name: string): Promise<Record<string, unknown>> {
    const reading = schemas.get(id) ?? readSchemas(appOf(id));
    schemas.set(id, reading);
    reading.catch(() => schemas.delete(id));
    return (await reading)[kind].get(name)!;
  }

  return {
    apps: () => catalog.apps.map(listing),
    actions: (app) => catalog.actions[app] ?? [],
    events: (app) => catalog.events[app] ?? [],
    version: (app) => byId.get(app)?.version,
    signInSpec(id) {
      const app = byId.get(id);
      if (!app?.signIn) return undefined;
      const { clientId: _whenListed, ...signIn } = app.signIn;
      return { package: app.package, ...signIn };
    },
    accessFor: (app, credentials) => accessFor(appOf(app), credentials),
    find: (words, apps) => findActions(catalog, words, apps),
    findEvents: (words, apps) => findEvents(catalog, words, apps),

    async describe(id, action) {
      actionOf(id, action);
      return schemaOf(id, "actions", action);
    },

    async describeEvent(id, event) {
      eventOf(id, event);
      return schemaOf(id, "events", event);
    },

    async runEvent({ app: id, signal, ...step }): Promise<AppEventResult> {
      let app: CatalogApp, folder: string;
      try {
        app = appOf(id);
        eventOf(id, step.event);
        folder = await packages.folder(app);
        signal?.throwIfAborted();
      } catch (error) {
        return { ok: false, why: "not-started", message: messageOf(error) };
      }
      const end = await start(app, folder, { do: "event", ...step }, signal);
      if (end.do === "event") return { ok: true, items: end.items, memory: end.memory, ...(end.reply ? { reply: end.reply } : {}) };
      if (end.do === "failed") return { ok: false, why: end.why, message: end.message, ...(end.status === undefined ? {} : { status: end.status }) };
      return { ok: false, ...ENDED[end.do === "ended" ? end.how : "crashed"] };
    },

    async choices({ app, action, access, input, field, search, of, signal, beforeStart }) {
      if (of === "event") eventOf(app, action);
      else actionOf(app, action);
      const folder = await packages.folder(appOf(app));
      beforeStart?.();
      const end = await start(appOf(app), folder, { do: "choices", action, access, input, field, search, ...(of ? { of } : {}) }, signal);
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
      return byId.has(id) ? json(res, 200, catalog.actions[id]) : json(res, 404, { error: "There is no such app." });
    },
  };
}
