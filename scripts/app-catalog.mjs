import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { askPackage } from "../apps/server/app-actions/package-process.ts";
import { createPackageStore } from "../apps/server/app-actions/packages.ts";
import { writeEvents } from "./app-catalog-events.mjs";

const run = promisify(execFile);
const OUT = join(dirname(fileURLToPath(import.meta.url)), "../apps/server/app-actions/catalog");
const WORK = process.env.APP_CATALOG_WORK;
if (!WORK) throw new Error("This downloads and loads every package of Activepieces: run it in a sandbox, with APP_CATALOG_WORK set to a folder there for the downloads.");
const PREFIX = /^@activepieces\/(?:piece-)?/u;

const IDS = JSON.parse(readFileSync(join(OUT, "ids.json"), "utf8"));
const FLOW_CATEGORIES = new Set(["CORE", "FLOW_CONTROL", "UNIVERSAL_AI"]);
const FLOW_TOOLS = new Set(["flow-helper", "http-oauth2", "json", "queue", "mcp", "mcp-client"]);
const SECOND_PACKAGES = new Set(["@activepieces/cashfree-payments"]);
const APPS_AMONG_CORE = new Set(["smtp"]);
const CHANGES_THOUGH_MARKED_READ = /^(?:add|create|edit|execute|remove|replace|send|start|stop)\b/iu;
const CHANGES = new Set(["surrealdb/surrealdb_run_graphql_query", "wedof/addExecutionTag"]);
const CALLS_ANYTHING = /custom_?\w*api_?call|^custom_action$|^(?:raw|custom)_?graphql/iu;

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return await response.json();
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1_000 * attempt));
    }
  }
}

async function each(list, atOnce, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => { for (let item = queue.shift(); item; item = queue.shift()) await work(item); }));
}

async function dependencyFiles(name, record) {
  if (!Object.keys(record.dependencies ?? {}).length) return { files: [] };
  const project = join(WORK, "locks", name.replace(PREFIX, ""));
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "lock", version: "1.0.0", dependencies: record.dependencies }));
  await run("npm", ["install", "--package-lock-only", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"], { cwd: project, timeout: 120_000 });
  const locked = Object.entries(JSON.parse(readFileSync(join(project, "package-lock.json"), "utf8")).packages).filter(([path]) => path);
  if (locked.some(([path]) => /node_modules\/(?:playwright|puppeteer)/u.test(path))) return { reason: "needs a browser" };
  if (locked.some(([, one]) => one.hasInstallScript || one.os || one.cpu)) return { reason: "native code" };
  return { files: locked.map(([unpackInto, one]) => ({ unpackInto, url: one.resolved, integrity: one.integrity })) };
}

const KINDS = { LONG_TEXT: "long-text", SECRET_TEXT: "secret", NUMBER: "number", CHECKBOX: "yes-no", STATIC_DROPDOWN: "choice" };
const KEYS_FOR_ADMINS = new Set(["serviceAccount", "privateKey"]);
const SECRET_NAME = /secret|password|token|api_?key|private_?key/iu;

function fieldsOf(auth) {
  const defaults = Object.fromEntries(auth.fields.filter((field) => field.default !== undefined).map((field) => [field.name, field.default]));
  const fields = auth.fields.map((field) => {
    const kind = KINDS[field.type] ?? "text";
    return {
      name: field.name, label: field.label, ...(field.help ? { help: field.help } : {}),
      kind: kind === "text" && SECRET_NAME.test(field.name) ? "secret" : kind,
      required: field.required && field.default === undefined,
      ...(kind === "choice" ? { choices: (field.choices ?? []).map(({ label, value }) => ({ label, value: String(value) })) } : {}),
    };
  });
  return { fields, defaults };
}

function signInOf(auth) {
  const { fields, defaults } = fieldsOf(auth);
  const filled = (text) => text.replace(/\{(\w+)\}/gu, (whole, name) => defaults[name] ?? whole);
  const parameters = { access_type: "offline", prompt: "consent", ...auth.extra, ...(auth.prompt ? { prompt: auth.prompt } : {}) };
  if (parameters.prompt === "omit") delete parameters.prompt;
  const fieldsToAsk = fields.filter((field) => field.required && !(field.name in defaults));
  return {
    way: { kind: "sign-in", fields: fieldsToAsk },
    signIn: {
      authorizeUrl: filled(auth.authorizeUrl), tokenUrl: filled(auth.tokenUrl), scopes: auth.scopes.map(filled), pkce: auth.pkce, parameters,
      ...(auth.authorizationMethod ? { authorizationMethod: auth.authorizationMethod } : {}),
    },
    signInDefaults: defaults,
  };
}

function waysOf(described, shared) {
  const found = { ways: [] };
  const oauth = described.auth.find((auth) => auth.type === "OAUTH2");
  if (oauth && shared) {
    const { way, signIn, signInDefaults } = signInOf(oauth);
    found.ways.push(way);
    found.signIn = signIn;
    if (Object.keys(signInDefaults).length) found.signInDefaults = signInDefaults;
  }
  const key = described.auth.find((auth) => ["SECRET_TEXT", "CUSTOM_AUTH", "BASIC_AUTH"].includes(auth.type));
  if (key && !(found.signIn && key.fields.some((field) => KEYS_FOR_ADMINS.has(field.name)))) {
    const { fields, defaults } = fieldsOf(key);
    found.ways.push({ kind: "key", fields, ...(key.help ? { help: key.help } : {}) });
    found.keyAuthType = key.type;
    if (Object.keys(defaults).length) found.keyDefaults = defaults;
  }
  if (!described.auth.length) found.ways.push({ kind: "none" });
  return found;
}

function effectOf(id, action) {
  if (action.mark === "DESTRUCTIVE") return "delete";
  const reads = (action.mark === "READ" || action.mark === "SEARCH") && !CHANGES_THOUGH_MARKED_READ.test(action.label) && !CHANGES.has(`${id}/${action.name}`);
  return reads ? "read" : "write";
}

const brief = (text, most) => { const line = (text ?? "").replace(/\s+/gu, " ").trim(); return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line; };

function actionsOf(id, described, dropped) {
  const forAi = described.actions.some((action) => action.audience === "ai");
  return described.actions.flatMap((action) => {
    const raw = action.name === "custom_api_call";
    const why = CALLS_ANYTHING.test(action.name) && !(raw && "binary" in action.schema.properties) ? "calls an address in a way we can't check"
      : action.flowOnly || /approval|request_action|wait_for/iu.test(action.name) ? "waits or needs a flow's store"
      : forAi && action.audience === "human" ? "has a twin made for AI" : null;
    if (why) { dropped[why] = (dropped[why] ?? 0) + 1; return []; }
    return [{ name: action.name, label: action.label, about: brief(action.about, 160), effect: raw ? "write" : effectOf(id, action), ...(raw ? { raw: true } : {}) }];
  });
}

const [pieces, shared] = await Promise.all([getJson("https://cloud.activepieces.com/api/v1/pieces"), getJson("https://secrets.activepieces.com/apps?edition=ce")]);
const store = createPackageStore(join(WORK, "packages"));
mkdirSync(join(WORK, "packages"), { recursive: true });
const left = {}, dropped = {}, apps = [], actions = {};
const leave = (reason, name, more = "") => { (left[reason] ??= []).push(`${name}${more}`); };

await each(pieces, 24, async (piece) => {
  const short = piece.name.replace(PREFIX, "");
  const id = IDS[piece.name] ?? short;
  if (FLOW_TOOLS.has(short) || (piece.categories?.some((one) => FLOW_CATEGORIES.has(one)) && !APPS_AMONG_CORE.has(short))) return leave("a tool for building flows", short);
  if (SECOND_PACKAGES.has(piece.name)) return leave("a second package of an app in the list", piece.name);
  const record = await getJson(`https://registry.npmjs.org/${piece.name}/${piece.version}`);
  const dependencies = await dependencyFiles(piece.name, record);
  if (dependencies.reason) return leave(dependencies.reason, short);
  const files = [{ unpackInto: "", url: record.dist.tarball, integrity: record.dist.integrity }, ...dependencies.files];
  const main = (record.main ?? "src/index.js").replace(/^\.\//u, "");
  const folder = await store.folder({ package: piece.name, version: piece.version, files });
  const described = await askPackage(main, folder, { do: "describe" });
  if (described.do !== "describe") return leave("doesn't load on its own", short, `: ${described.message ?? described.how}`);
  const { ways, ...access } = waysOf(described, piece.name in shared);
  if (!ways.length) return leave(described.auth.some((auth) => auth.type === "OAUTH2") ? "needs an OAuth app of our own" : "no way in we have", short);
  const kept = actionsOf(id, described, dropped);
  if (!kept.length) return leave("has no action", short);
  actions[id] = kept;
  apps.push({
    id, label: described.label, about: brief(described.about, 240), categories: described.categories.map((one) => one.toLowerCase().replaceAll("_", " ")),
    ways, actions: kept.length, package: piece.name, version: piece.version, main, logo: described.logo, files, ...access,
  });
});

const byId = (a, b) => (a.id < b.id ? -1 : 1);
apps.sort(byId);
const doubled = apps.filter((app, index) => apps[index - 1]?.id === app.id);
if (doubled.length) throw new Error(`Two packages want the same id: ${doubled.map((app) => app.id)}`);
const lines = (list) => `[\n${list.map((one) => JSON.stringify(one)).join(",\n")}\n]\n`;
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "apps.json"), lines(apps));
writeFileSync(join(OUT, "actions.json"), `{\n${apps.map((app) => `${JSON.stringify(app.id)}:${JSON.stringify(actions[app.id])}`).join(",\n")}\n}\n`);
const events = await writeEvents(WORK);

const total = Object.values(actions).flat();
const count = (test) => total.filter(test).length;
console.log(JSON.stringify({
  packages: pieces.length, apps: apps.length, actions: total.length,
  effects: { read: count((one) => one.effect === "read"), write: count((one) => one.effect === "write"), delete: count((one) => one.effect === "delete"), raw: count((one) => one.raw) },
  ways: Object.fromEntries(["sign-in", "key", "none"].map((kind) => [kind, apps.filter((app) => app.ways.some((way) => way.kind === kind)).length])),
  leftOut: Object.fromEntries(Object.entries(left).map(([reason, names]) => [reason, { count: names.length, names: names.sort().join(", ") }])),
  actionsLeftOut: dropped, events,
}, null, 1));
