import diagnostics from "node:diagnostics_channel";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { lookup, type LookupAddress } from "node:dns";
import { BlockList, isIP, Socket, type LookupFunction } from "node:net";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import tls from "node:tls";
import { isDeepStrictEqual } from "node:util";

import type { AppRunFailure } from "./contract.ts";
import type { AppEventWay } from "../../../packages/shared/connected-apps.ts";
import type { DescribedAuth, DescribedEvent, EventMemory, EventReply, EventStep, OffLimits, RunnerAnswer, RunnerInput, RunnerRequest, WireFile } from "./runner-protocol.ts";

type Json = Record<string, unknown>;
type Call = (...args: never[]) => unknown;

interface Prop {
  type: string;
  displayName?: string;
  description?: string;
  required?: boolean;
  defaultValue?: unknown;
  streaming?: boolean;
  properties?: Record<string, Prop>;
  options?: { options?: { label: string; value: unknown }[] } | ((input: Json, context: Json) => Promise<{ options?: { label: string; value: unknown }[]; placeholder?: string }>);
  props?: (input: Json, context: Json) => Promise<Record<string, Prop>>;
}

interface Auth extends Json {
  type: string;
  displayName?: string;
  description?: string;
  props?: Record<string, Prop>;
  username?: { displayName?: string; description?: string };
  password?: { displayName?: string; description?: string };
  validate?: (params: Json) => Promise<{ valid: boolean; error?: string }>;
  getConnectionIdentifier?: (params: Json) => Promise<string | undefined>;
  refresh?: { generate: (params: Json) => Promise<{ access_token: string }> };
}

interface Action {
  name: string;
  displayName: string;
  description: string;
  audience?: "human" | "ai" | "both";
  classification?: "READ" | "SEARCH" | "WRITE" | "DESTRUCTIVE";
  aiMetadata?: { description?: string };
  props: Record<string, Prop>;
  run: (context: Json) => Promise<unknown>;
}

interface Handshake { strategy: "NONE" | "HEADER_PRESENT" | "QUERY_PRESENT" | "BODY_PARAM_PRESENT"; paramName?: string }

interface Trigger {
  name: string;
  displayName: string;
  description: string;
  type: "POLLING" | "WEBHOOK" | "APP_WEBHOOK" | "MANUAL";
  aiMetadata?: { description?: string };
  props: Record<string, Prop>;
  handshakeConfiguration?: Handshake;
  onHandshake?: (context: Json) => Promise<EventReply>;
  onEnable: (context: Json) => Promise<void>;
  onDisable: (context: Json) => Promise<void>;
  onRenew?: (context: Json) => Promise<void>;
  run: (context: Json) => Promise<unknown>;
}

interface Piece {
  displayName: string;
  description?: string;
  logoUrl?: string;
  categories?: string[];
  auth?: Auth | Auth[];
  actions: () => Record<string, Action>;
  triggers?: () => Record<string, Trigger>;
  getContextInfo?: () => { version?: string };
}

const MAX_OUTPUT = 1_000_000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_MESSAGE = 500;
const MAX_EVENTS = 200;
const MAX_EVENT = 48_000;
const FLOW_ONLY = /\bcreateWaitpoint\b|\bwaitForWaitpoint\b|\.pause\(|\bgenerateResumeUrl\b|\.store\.(?:get|put|delete)\b|\bstore:\s*\w+\.store\b|\.flows\.(?:list|current)\b|\.connections\.get\(/u;

class Refusal extends Error {
  readonly why: AppRunFailure;
  constructor(why: AppRunFailure, message: string) {
    super(message);
    this.why = why;
  }
}

const isRecord = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const absent = (value: unknown): value is null | undefined => value === undefined || value === null;

const sayOnStdout = process.stdout.write.bind(process.stdout);

function closeProcess(): void {
  process.stdout.write = () => true;
  process.stderr.write = () => true;
  process.env = {};
  for (const name of ["_linkedBinding", "binding", "dlopen", "kill", "_kill", "_debugProcess"]) {
    Object.defineProperty(process, name, { value: undefined, writable: false, configurable: false });
  }
}

const traffic = { sites: new Set<string>(), mayVisit: null as ((site: string) => boolean) | null, tried: false, reached: false, refused: undefined as Refusal | undefined, only: null as { host: string; port: number; tls: boolean } | null, last: null as { status: number; signed: boolean } | null };

interface Destination { host?: string; port?: number | string; lookup?: LookupFunction }

/** `connect` takes options, or a port and a host; `net.connect` passes both forms on as one array. */
function destinationIn(args: unknown[]): Destination {
  const given = Array.isArray(args[0]) ? args[0] as unknown[] : args;
  if (isRecord(given[0])) given[0] = { ...given[0] };
  else if (Number(given[0]) > 0) given[0] = { port: given[0], host: typeof given[1] === "string" ? given.splice(1, 1)[0] : undefined };
  return isRecord(given[0]) ? given[0] : {};
}

const family = (address: string) => (isIP(address) === 6 ? "ipv6" : "ipv4");

function keepOff(offLimits: OffLimits[], placesOfAccount: Set<string>): (to: Destination) => void {
  const closed = offLimits.map(({ closedPorts, exceptAccount, atNetworks }) => {
    const addresses = new BlockList();
    for (const [address, prefixLength] of atNetworks) addresses.addSubnet(address, prefixLength, family(address));
    return { closes: ({ port }: Destination, host: string) => closedPorts === "all" ? !(exceptAccount && placesOfAccount.has(`${host}:${port}`)) : closedPorts.includes(Number(port)), all: closedPorts === "all", addresses };
  });
  const refusal = (all: boolean) => traffic.refused = new Refusal("wrong-input", all ? "That address is on this computer or a private network. An event only goes there when the account itself names it, with that port." : "That address belongs to Tako itself. An app can't open it.");
  return (to) => {
    const host = (to.host || "localhost").toLowerCase(), here = closed.filter(({ closes }) => closes(to, host));
    if (!here.length) return;
    const closedAt = (found: string) => { const [address] = found.split("%") as [string]; return here.findLast(({ addresses }) => addresses.check(address, family(address))); };
    if (isIP(host)) {
      const shut = closedAt(host);
      if (shut) throw refusal(shut.all);
      return;
    }
    const find = to.lookup ?? (lookup as LookupFunction);
    to.lookup = (name, options, done) => find(name, options, (error, found, foundFamily) => {
      const addresses = ([found ?? []].flat() as (string | LookupAddress)[]).map((one) => typeof one === "string" ? one : one.address);
      const shut = error ? undefined : addresses.map(closedAt).find(Boolean);
      if (shut) done(refusal(shut.all), found, foundFamily);
      else done(error, found, foundFamily);
    });
  };
}

function watchTraffic(secrets: string[], offLimits: OffLimits[], placesOfAccount: Set<string>): void {
  const connect = Socket.prototype.connect as Call;
  const refuseTako = keepOff(offLimits, placesOfAccount);
  Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
    traffic.tried = true;
    const to = destinationIn(args);
    const { only } = traffic;
    if (only && (to.host !== only.host || Number(to.port) !== only.port || this instanceof tls.TLSSocket !== only.tls)) throw new Refusal("wrong-input", "This call may only reach the app's own address.");
    refuseTako(to);
    const site = `${this instanceof tls.TLSSocket ? "https" : "http"}://${(to.host || "localhost").toLowerCase()}:${to.port}`;
    if (traffic.mayVisit?.(site) === false) throw traffic.refused = new Refusal("wrong-input", `The event leads to ${site}, which isn't an address the app uses.`);
    traffic.sites.add(site);
    this.once(this instanceof tls.TLSSocket ? "secureConnect" : "connect", () => { traffic.reached = true; });
    return connect.apply(this, args as never[]);
  } as typeof Socket.prototype.connect;

  const signed = (text: string) => /authorization/iu.test(text) || secrets.some((secret) => text.includes(secret));
  diagnostics.subscribe("undici:request:headers", (message) => {
    const { request, response } = message as { request: { headers: unknown; path: string }; response: { statusCode: number } };
    traffic.last = { status: response.statusCode, signed: signed(`${request.path}\n${String(request.headers)}`) };
  });
  diagnostics.subscribe("http.client.response.finish", (message) => {
    const { request, response } = message as { request: { path: string; getHeaders: () => Json }; response: { statusCode: number } };
    traffic.last = { status: response.statusCode, signed: signed(`${request.path}\n${JSON.stringify(request.getHeaders())}`) };
  });
}

/** Activepieces' HTTP client sets NODE_TLS_REJECT_UNAUTHORIZED to "0" on every request (pieces-common, fetch-http-client.ts). */
function keepCertificateChecks(): void {
  const connect = tls.connect as Call;
  tls.connect = ((...args: unknown[]) => {
    const at = args.findIndex(isRecord);
    if (at >= 0) args[at] = { ...(args[at] as Json), rejectUnauthorized: true };
    else args.splice(args.findIndex((arg) => typeof arg === "function") >>> 0, 0, { rejectUnauthorized: true });
    return connect.apply(tls, args as never[]);
  }) as typeof tls.connect;
}

function secretsOf(value: unknown, key = ""): string[] {
  if (typeof value === "string") return value.length >= 8 && /token|secret|key|pass|auth|credential/iu.test(key) ? [value] : [];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([name, inner]) => secretsOf(inner, Array.isArray(value) ? key : name));
}

function hide(text: string, secrets: string[]): string {
  return secrets.reduce((shown, secret) => shown.replaceAll(JSON.stringify(secret).slice(1, -1), "•••").replaceAll(secret, "•••"), text);
}

const choicesOf = (prop: Prop) => (isRecord(prop.options) ? (prop.options as { options?: { label: string; value: unknown }[] }).options : undefined) ?? [];

function chosen(prop: Prop, value: unknown): unknown {
  const choices = choicesOf(prop);
  if (!choices.length || value === prop.defaultValue) return value;
  return choices.find((choice) => isDeepStrictEqual(choice.value, value) || (typeof value !== "object" && String(choice.value) === String(value)))?.value;
}

function schemaOfProp(prop: Prop, name: string): Json | null {
  const choices = choicesOf(prop);
  const listed = choices.length
    ? { enum: choices.map((choice) => choice.value), ...(choices.some((choice) => String(choice.value) !== choice.label) ? { labels: choices.map((choice) => choice.label) } : {}) }
    : {};
  const look = { choices: true };
  const shape: Record<string, () => Json> = {
    NUMBER: () => ({ type: "number" }),
    CHECKBOX: () => ({ type: "boolean" }),
    DATE_TIME: () => ({ type: "string", format: "date-time" }),
    DATE_RANGE: () => ({ type: "object" }),
    ARRAY: () => ({ type: "array", items: prop.properties ? schemaOf(prop.properties) : { type: "string" } }),
    OBJECT: () => ({ type: "object" }),
    JSON: () => ({ type: ["object", "array"] }),
    FILE: () => ({ type: "object", properties: { $file: { type: "string" } }, required: ["$file"] }),
    STATIC_DROPDOWN: () => listed,
    STATIC_MULTI_SELECT_DROPDOWN: () => ({ type: "array", items: listed }),
    DROPDOWN: () => look,
    MULTI_SELECT_DROPDOWN: () => ({ type: "array", ...look }),
    DYNAMIC: () => ({ type: "object", ...look }),
  };
  if (prop.type === "MARKDOWN") return null;
  const title = prop.displayName && prop.displayName !== name ? { title: prop.displayName } : {};
  return {
    ...(shape[prop.type]?.() ?? { type: "string" }), ...title,
    ...(prop.description ? { description: prop.description } : {}),
    ...(absent(prop.defaultValue) || prop.defaultValue === "" ? {} : { default: prop.defaultValue }),
  };
}

function schemaOf(props: Record<string, Prop>): Json {
  const entries = Object.entries(props).flatMap(([name, prop]) => {
    const schema = schemaOfProp(prop, name);
    return schema ? [[name, schema] as const] : [];
  });
  const required = entries.map(([name]) => name).filter((name) => props[name]!.required);
  return { type: "object", properties: Object.fromEntries(entries), ...(required.length ? { required } : {}), additionalProperties: false };
}

const RAW_SHAPE = ["url", "method", "headers", "queryParams", "body_type", "body"];
const isRaw = (action: Action) => action.name === "custom_api_call" && RAW_SHAPE.every((name) => name in action.props);
const rawExtras = (action: Action) => Object.fromEntries(Object.entries(action.props)
  .filter(([name]) => ![...RAW_SHAPE, "response_is_binary", "failsafe", "timeout", "followRedirects"].includes(name)));

function rawSchema(action: Action): Json {
  const extras = schemaOf(rawExtras(action));
  return {
    type: "object",
    properties: {
      method: { type: "string", enum: ["GET", "POST", "PATCH", "PUT", "DELETE", "HEAD"] },
      path: { type: "string", description: "A path on the app's own address, starting with one /" },
      query: { type: "object" }, headers: { type: "object" }, body: { type: ["object", "array"] },
      binary: { type: "boolean", description: "The answer is a file" },
      ...(extras.properties as Json),
    },
    required: ["method", "path", ...((extras.required as string[] | undefined) ?? [])],
    additionalProperties: false,
  };
}

function describeAuth(auth: Auth): DescribedAuth {
  const fields = auth.type === "SECRET_TEXT" ? [{ name: "secret_text", label: auth.displayName ?? "Key", type: "SECRET_TEXT", required: true }]
    : auth.type === "BASIC_AUTH" ? (["username", "password"] as const).map((name) => ({
        name, label: auth[name]?.displayName ?? name, ...(auth[name]?.description ? { help: auth[name].description } : {}),
        type: name === "password" ? "SECRET_TEXT" : "SHORT_TEXT", required: true,
      }))
    : Object.entries(auth.props ?? {}).filter(([, prop]) => prop.type !== "MARKDOWN").map(([name, prop]) => ({
        name, label: prop.displayName ?? name, ...(prop.description ? { help: prop.description } : {}), type: prop.type, required: Boolean(prop.required),
        ...(absent(prop.defaultValue) || prop.defaultValue === "" ? {} : { default: prop.defaultValue }),
        ...(isRecord(prop.options) ? { choices: (prop.options as { options?: { label: string; value: unknown }[] }).options ?? [] } : {}),
      }));
  const notes = Object.values(auth.props ?? {}).filter((prop) => prop.type === "MARKDOWN").map((prop) => prop.description);
  const help = [auth.description, ...notes].filter(Boolean).join("\n\n");
  return {
    type: auth.type, ...(help ? { help } : {}), fields,
    ...(auth.type === "OAUTH2" ? {
      authorizeUrl: auth.authUrl as string, tokenUrl: auth.tokenUrl as string, scopes: auth.scope as string[], pkce: Boolean(auth.pkce),
      ...(auth.prompt ? { prompt: auth.prompt as string } : {}), ...(auth.extra ? { extra: auth.extra as Record<string, string> } : {}),
      ...(auth.authorizationMethod ? { authorizationMethod: auth.authorizationMethod as "HEADER" | "BODY" } : {}),
    } : {}),
  };
}

const EMPTY_BODY = /\{\s*(?:return;?)?\s*\}\s*$/u;

function wayOf({ type, props, onEnable }: Trigger): AppEventWay | null {
  if (type === "POLLING") return "check";
  if (type === "APP_WEBHOOK") return "owner";
  if (type !== "WEBHOOK") return null;
  const saysToPasteIt = Object.values(props).some((prop) => prop.type === "MARKDOWN" && /webhookUrl/u.test(`${prop.description ?? ""}${String(prop.defaultValue ?? "")}`));
  return saysToPasteIt || EMPTY_BODY.test(String(onEnable)) ? "by-hand" : "push";
}

function describeEvents(piece: Piece): DescribedEvent[] {
  return Object.values(piece.triggers?.() ?? {}).flatMap((event) => {
    const way = wayOf(event);
    return way ? [{ name: event.name, label: event.displayName, about: event.description, way, schema: { ...schemaOf(event.props), description: event.aiMetadata?.description ?? event.description } }] : [];
  });
}

function describe(piece: Piece): RunnerAnswer {
  return {
    do: "describe", label: piece.displayName, about: piece.description ?? "", logo: piece.logoUrl ?? "", categories: piece.categories ?? [],
    auth: [piece.auth ?? []].flat().map(describeAuth),
    actions: Object.values(piece.actions()).map((action) => ({
      name: action.name, label: action.displayName, about: action.description,
      ...(action.audience ? { audience: action.audience } : {}), ...(action.classification ? { mark: action.classification } : {}),
      flowOnly: FLOW_ONLY.test(String(action.run)),
      schema: { ...(isRaw(action) ? rawSchema(action) : schemaOf(action.props)), description: action.aiMetadata?.description ?? action.description },
    })),
    events: describeEvents(piece),
  };
}

function parsed(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}

function fileFrom(value: unknown, prop: Prop, files: Map<string, WireFile>): unknown {
  const file = isRecord(value) && typeof value.$file === "string" ? files.get(value.$file) : undefined;
  if (!file) return undefined;
  const data = Buffer.from(file.base64, "base64");
  const extension = file.name.includes(".") ? file.name.split(".").at(-1) : undefined;
  return prop.streaming
    ? { filename: file.name, extension, size: data.length, body: Readable.from(data) }
    : { filename: file.name, data, extension, base64: file.base64 };
}

function fitted(prop: Prop, value: unknown, files: Map<string, WireFile>, where: string): unknown {
  switch (prop.type) {
    case "NUMBER": {
      const number = typeof value === "string" && value.trim() === "" ? Number.NaN : Number(value);
      return Number.isNaN(number) ? undefined : number;
    }
    case "CHECKBOX": return typeof value === "boolean" ? value : value === "true" ? true : value === "false" ? false : undefined;
    case "DATE_TIME": {
      const text = String(value).trim();
      const date = new Date(/(?:z|[+-]\d\d:?\d\d)$/iu.test(text) || !text.includes(":") ? text : `${text}Z`);
      return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
    }
    case "OBJECT": case "DYNAMIC": case "DATE_RANGE": { const object = typeof value === "string" ? parsed(value) : value; return isRecord(object) ? object : undefined; }
    case "JSON": { const json = typeof value === "string" ? parsed(value) : value; return json && typeof json === "object" ? json : undefined; }
    case "FILE": return fileFrom(value, prop, files);
    case "STATIC_DROPDOWN": return chosen(prop, value);
    case "STATIC_MULTI_SELECT_DROPDOWN": { const values = (Array.isArray(value) ? value : [value]).map((one) => chosen(prop, one)); return values.includes(undefined) ? undefined : values; }
    case "MULTI_SELECT_DROPDOWN": return Array.isArray(value) ? value : [value];
    case "ARRAY": {
      if (!Array.isArray(value)) return undefined;
      return prop.properties ? value.map((item, index) => isRecord(item) ? prepared(prop.properties!, item, files, `${where}[${index}].`) : undefined) : value;
    }
    case "DROPDOWN": return value;
    default: return typeof value === "object" ? JSON.stringify(value) : String(value);
  }
}

function prepared(props: Record<string, Prop>, input: Json, files: Map<string, WireFile>, where = ""): Json {
  for (const name of Object.keys(input)) {
    if (!props[name] || props[name].type === "MARKDOWN") throw new Refusal("wrong-input", `There is no field "${where}${name}". The fields are: ${Object.keys(schemaOf(props).properties as Json).join(", ") || "none"}.`);
  }
  const out: Json = {};
  for (const [name, prop] of Object.entries(props)) {
    if (prop.type === "MARKDOWN") continue;
    const given = absent(input[name]) || (input[name] === "" && !prop.required) ? prop.defaultValue : input[name];
    if (absent(given)) {
      if (prop.required) throw new Refusal("wrong-input", `The field "${where}${name}" is missing.`);
      out[name] = undefined;
      continue;
    }
    const value = fitted(prop, given, files, `${where}${name}`);
    const holes = Array.isArray(value) && value.includes(undefined);
    if (value === undefined || holes) throw new Refusal("wrong-input", `The field "${where}${name}" doesn't fit: ${JSON.stringify(schemaOfProp(prop, name))}`);
    out[name] = value;
  }
  return out;
}

const RAW_HEADERS = /^(?:accept|accept-language|content-type|if-match|if-none-match|if-modified-since|idempotency-key|prefer|range|[a-z-]*version)$/iu;
const RAW_SIGN_IN = /^(?:key|api_?-?key|auth|authorization|token|access_?-?token|secret|password|signature)$|method/iu;

function climbs(path: string): boolean {
  const [steps] = path.split("?") as [string];
  try {
    return decodeURIComponent(steps).split(/[/\\]/u).some((step) => step === "." || step === "..");
  } catch {
    return true;
  }
}

async function preparedRaw(action: Action, input: Json, auth: unknown, context: Json): Promise<Json> {
  const { method, path, query = {}, headers = {}, body, binary, ...extras } = input;
  if (typeof path !== "string" || !/^\/(?![/\\])[^\\\s#]*$/u.test(path)) throw new Refusal("wrong-input", "\"path\" must be a path on the app's own address that starts with one /.");
  if (climbs(path)) throw new Refusal("wrong-input", "\"path\" can't hold . or .. as a step.");
  if (typeof method !== "string" || !["GET", "POST", "PATCH", "PUT", "DELETE", "HEAD"].includes(method)) throw new Refusal("wrong-input", "\"method\" must be GET, POST, PATCH, PUT, DELETE or HEAD.");
  if (!isRecord(query) || !isRecord(headers)) throw new Refusal("wrong-input", "\"query\" and \"headers\" must be objects.");
  for (const name of Object.keys(headers)) if (!RAW_HEADERS.test(name)) throw new Refusal("wrong-input", `The header "${name}" can't be set.`);
  for (const name of [...Object.keys(query), ...new URL(path, "https://app.invalid").searchParams.keys()]) {
    if (RAW_SIGN_IN.test(name)) throw new Refusal("wrong-input", `"${name}" can't be set in the address.`);
  }
  const url = await action.props.url!.props!({ auth }, context).then((fields) => fields.url?.defaultValue).catch(() => undefined);
  if (typeof url !== "string" || !URL.canParse(url)) throw new Refusal("wrong-input", "This app doesn't say its own address, so calls to it by path aren't possible.");
  const own = new URL(url);
  const secure = own.protocol === "https:";
  traffic.only = { host: own.hostname.replace(/^\[|\]$/gu, ""), port: Number(own.port) || (secure ? 443 : 80), tls: secure };
  return {
    ...prepared(rawExtras(action), extras, new Map()),
    url: { url: path }, method, headers, queryParams: query,
    ...(absent(body) ? {} : { body_type: "json", body: { data: body } }),
    response_is_binary: binary === true, failsafe: false, followRedirects: false,
  };
}

const flowOnly = () => { throw new Refusal("wrong-input", "This action works only inside a flow."); };

function contextOf(auth: unknown, propsValue: Json, kept: WireFile[], name: string): Json {
  const keep = async ({ fileName, data }: { fileName?: string; data: Buffer | Readable }) => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of Buffer.isBuffer(data) || data instanceof Uint8Array ? [data] : data) {
      size += chunk.length;
      if (size > MAX_FILE_BYTES) throw new Refusal("wrong-input", "The file is larger than 25 MB.");
      chunks.push(Buffer.from(chunk));
    }
    return keepFile(kept, fileName, Buffer.concat(chunks));
  };
  return {
    auth, propsValue, executionType: "BEGIN", step: { name }, tags: { add: async () => {} }, output: { update: async () => {} },
    server: { apiUrl: "", publicUrl: "", token: "" }, project: { id: "", externalId: async () => undefined },
    files: { write: keep, upload: async (file: Parameters<typeof keep>[0]) => { const ref = await keep(file); return { id: ref, url: ref }; } },
    run: { id: "", canPause: false, stop: () => {}, respond: () => {}, createWaitpoint: flowOnly, waitForWaitpoint: flowOnly, pause: flowOnly },
    store: { get: flowOnly, put: flowOnly, delete: flowOnly }, flows: { list: flowOnly, current: { id: "", version: { id: "" } } }, connections: { get: flowOnly },
    generateResumeUrl: flowOnly,
  };
}

/** Activepieces' `store` of a trigger (pieces-framework, context/index.ts): `put` gives back what it kept. */
function storeOver(memory: EventMemory): Json {
  return {
    get: async (key: string) => memory[key] ?? null,
    put: async (key: string, value: unknown) => { memory[key] = value; return value; },
    delete: async (key: string) => { delete memory[key]; },
  };
}

const HANDSHAKE_IN = { HEADER_PRESENT: "headers", QUERY_PRESENT: "queryParams", BODY_PARAM_PRESENT: "body" } as const;

function isHandshake({ handshakeConfiguration: how }: Trigger, sent: Json): boolean {
  if (!how || how.strategy === "NONE" || !how.paramName) return false;
  const part = sent[HANDSHAKE_IN[how.strategy]];
  return isRecord(part) && (part[how.paramName] ?? part[how.paramName.toLowerCase()]) !== undefined;
}

const fittedEvent = (item: unknown): unknown => {
  const text = JSON.stringify(item) ?? "null";
  return text.length <= MAX_EVENT ? item : { truncated: true, start: text.slice(0, MAX_EVENT) };
};

const SITES = "tako:sites";

function* sitesIn(access: unknown): Generator<string> {
  if (access && typeof access === "object") for (const inner of Object.values(access)) yield* sitesIn(inner);
  else if (typeof access === "string" && /^https?:/iu.test(access) && URL.canParse(access)) {
    const { protocol, hostname, port } = new URL(access);
    yield `${protocol}//${hostname.replace(/^\[|\]$/gu, "")}:${port || (protocol === "https:" ? 443 : 80)}`;
  }
}

const HOLDS_HOST = /url|host|domain|server|broker|endpoint|root|address/iu;

function placesNamedIn({ port: ownPort, ...fields }: Json): string[] {
  const texts = Object.entries(fields).filter(([name]) => HOLDS_HOST.test(name)).flatMap(([, value]) => String(value).split(/[\s,]+/u));
  return texts.flatMap((text) => {
    const bare = !text.includes("://"), address = bare ? `http://${text}` : text;
    if (!URL.canParse(address)) return [];
    const { protocol, hostname, port } = new URL(address), said = port || ownPort;
    const ports: unknown[] = said ? [said] : bare ? [80, 443] : [/^(?:https|wss):$/u.test(protocol) ? 443 : 80];
    return ports.map((one) => `${hostname.replace(/^\[|\]$/gu, "").toLowerCase()}:${one}`);
  });
}

function sitesInPackage(): Set<string> {
  const folder = dirname(process.argv[2]!);
  const code = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) => /\.[cm]?js$/u.test(name) && !name.includes("node_modules")).map((name) => readFileSync(join(folder, name), "utf8"));
  const hosts = code.flatMap((text) => [...text.matchAll(/https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?=[/"'`?$])/giu)].map(([, host]) => host!.toLowerCase()));
  return new Set(hosts.filter((host) => !isIP(host)).map((host) => `https://${host}:443`));
}

async function runEvent(event: Trigger, auth: unknown, { step, input, memory: before, address = "", sent }: EventStep): Promise<RunnerAnswer> {
  const memory = structuredClone(before), kept: WireFile[] = [];
  const context: Json = {
    ...contextOf(auth, prepared(event.props, input, new Map()), kept, event.name),
    store: storeOver(memory), webhookUrl: address, payload: sent ?? { body: {}, headers: {}, queryParams: {} },
    setSchedule: () => {}, app: { createListeners: () => {} },
  };
  if (sent) {
    const known = new Set([...(memory[SITES] as string[] | undefined ?? []), ...sitesIn(auth)]);
    let written: Set<string> | undefined;
    traffic.mayVisit = (site) => known.has(site) || (written ??= sitesInPackage()).has(site);
  }
  if (step === "read" && sent && event.onHandshake && isHandshake(event, sent as unknown as Json)) {
    return { do: "event", items: [], memory, reply: await event.onHandshake(context) };
  }
  if (step !== "read") {
    await { start: event.onEnable, renew: event.onRenew, stop: event.onDisable }[step]?.call(event, context);
    if (step === "start") memory[SITES] = [...traffic.sites];
    return { do: "event", items: [], memory };
  }
  const found = await event.run(context);
  const items = (Array.isArray(found) ? found : absent(found) ? [] : [found]).slice(-MAX_EVENTS);
  return { do: "event", items: items.map((item) => fittedEvent(settled(item, kept))), memory };
}

const FILE_MARK = "app-file:";

function keepFile(kept: WireFile[], name: string | undefined, bytes: Buffer): string {
  if (bytes.length > MAX_FILE_BYTES) throw new Refusal("wrong-input", "The file is larger than 25 MB.");
  const ref = `${FILE_MARK}${kept.length + 1}`;
  kept.push({ ref, name: name || "file", base64: bytes.toString("base64") });
  return ref;
}

function settled(value: unknown, kept: WireFile[], above: object[] = []): unknown {
  if (typeof value === "bigint") return String(value);
  if (typeof value === "string") return kept.some((file) => file.ref === value) ? { $file: value } : value;
  if (!value || typeof value !== "object") return value;
  if (value instanceof ArrayBuffer) return { $file: keepFile(kept, undefined, Buffer.from(value)) };
  if (ArrayBuffer.isView(value)) return { $file: keepFile(kept, undefined, Buffer.from(value.buffer, value.byteOffset, value.byteLength)) };
  if (above.includes(value)) return undefined;
  if (typeof (value as { toJSON?: unknown }).toJSON === "function") return settled((value as { toJSON: () => unknown }).toJSON(), kept, [...above, value]);
  const inside = [...above, value];
  return Array.isArray(value) ? value.map((item) => settled(item, kept, inside)) : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, settled(item, kept, inside)]));
}

function bounded(output: unknown): unknown {
  const text = JSON.stringify(output) ?? "null";
  return text.length <= MAX_OUTPUT ? output ?? null : { truncated: true, size: text.length, start: text.slice(0, MAX_OUTPUT) };
}

const SIGNED_OUT = new Set(["invalid_auth", "not_authed", "token_revoked", "token_expired", "account_inactive", "invalid_grant", "invalid_token", "expired_access_token", "invalid_access_token"]);
const NOT_ALLOWED = new Set(["missing_scope", "not_allowed_token_type", "no_permission", "restricted_action", "not_in_channel", "access_denied", "insufficient_scope", "ekm_access_denied"]);
const TOO_MANY = new Set(["ratelimited", "rate_limited", "ratelimitexceeded", "userratelimitexceeded", "quotaexceeded"]);

const bodyOf = (error: Json): unknown => {
  const response = isRecord(error.response) ? error.response : {};
  const body = response.body ?? response.data ?? error.data ?? error.body;
  return typeof body === "string" ? parsed(body) ?? body : body;
};

function wordsIn(value: unknown, depth = 0): string[] {
  if (typeof value === "string") return value.length < 60 ? [value.toLowerCase()] : [];
  if (!value || typeof value !== "object" || depth > 3) return [];
  return Object.entries(value).filter(([key]) => Array.isArray(value) || /^(?:error|errors|code|reason|status|type|name)$/iu.test(key)).flatMap(([, inner]) => wordsIn(inner, depth + 1));
}

function saidIn(value: unknown, depth = 0): string | undefined {
  if (typeof value === "string") return /^\s*(?:<|$)/u.test(value) ? undefined : value.trim();
  if (!value || typeof value !== "object" || depth > 4) return undefined;
  const fields = value as Json;
  for (const key of Array.isArray(value) ? ["0"] : ["message", "error_description", "error_message", "detail", "details", "description", "title", "error", "errors", "msg"]) {
    const found = saidIn(fields[key], depth + 1);
    if (found) return found;
  }
  return undefined;
}

function failureOf(thrown: unknown): Extract<RunnerAnswer, { do: "failed" }> {
  const chain: Json[] = [];
  for (let error = thrown; error && typeof error === "object" && chain.length < 5; error = (error as Json).cause) chain.push(error as Json);
  const refusal = chain.find((error) => error instanceof Refusal) as Refusal | undefined ?? traffic.refused;
  if (refusal) return { do: "failed", why: traffic.reached ? "unknown" : refusal.why, message: refusal.message };

  const last = traffic.last && traffic.last.status >= 400 ? traffic.last : null;
  const named = chain.flatMap((error) => [isRecord(error.response) ? error.response.status : undefined, error.status, error.statusCode, error.code]).map(Number)
    .find((status) => status >= 400 && status < 600);
  const status = named ?? last?.status;
  const body = chain.map(bodyOf).find((one) => !absent(one));
  const words = [...wordsIn(body), ...chain.flatMap((error) => typeof error.code === "string" ? [error.code.toLowerCase()] : [])];
  const own = chain[0]?.message;
  const plain = typeof own === "string" && !isRecord(parsed(own)) ? own : undefined;
  const message = saidIn(body) ?? plain ?? (status === undefined ? "The action failed." : `The app answered ${status}.`);

  const known = (set: Set<string>) => words.some((word) => set.has(word));
  const otherAddress = last?.status === 401 && !last.signed;
  const why: AppRunFailure = !traffic.reached ? (traffic.tried ? "not-started" : "wrong-input")
    : known(TOO_MANY) || status === 429 ? "too-many-requests"
    : known(NOT_ALLOWED) ? "not-allowed"
    : known(SIGNED_OUT) || (status === 401 && !otherAddress) || (isRecord(body) && isRecord(body.error) && body.error.type === "OAuthException" && body.error.code === 190) ? "signed-out"
    : status === 403 || status === 402 ? "not-allowed"
    : status !== undefined && status < 500 ? "wrong-input"
    : "unknown";
  return { do: "failed", why, message, ...(status === undefined ? {} : { status }) };
}

/** Slack answers 200 with `{ ok: false, error }`. */
function refusedInside(output: unknown): string | undefined {
  const said = isRecord(output) && isRecord(output.body) ? output.body : output;
  return isRecord(said) && said.ok === false && typeof said.error === "string" && SIGNED_OUT.has(said.error) ? said.error : undefined;
}

const ACCESS_TYPES: Record<string, string> = { CLOUD_OAUTH2: "OAUTH2" };

async function answer(piece: Piece, request: RunnerRequest): Promise<RunnerAnswer> {
  if (request.do === "describe") return describe(piece);
  const type = String(request.access.type ?? "");
  const auth = [piece.auth ?? []].flat().find((one) => one.type === (ACCESS_TYPES[type] ?? type));
  const plain = type === "SECRET_TEXT" ? request.access.secret_text : type === "CUSTOM_AUTH" ? request.access.props : request.access;
  const server = { apiUrl: "", publicUrl: "" };

  if (request.do === "check") {
    const verdict = await auth?.validate?.({ auth: plain, server });
    if (verdict && !verdict.valid) return { do: "check", ok: false, message: verdict.error || "The app didn't accept this." };
    const identity = await auth?.getConnectionIdentifier?.({ auth: plain, server }).catch(() => undefined);
    return { do: "check", ok: true, ...(identity ? { identity } : {}) };
  }

  const renewed = auth?.refresh ? { ...request.access, access_token: (await auth.refresh.generate({ auth: plain, server })).access_token } : request.access;
  /** Packages built before context versions take the bare key (Activepieces' connection-resolver.ts, context V0). */
  const given = type === "" ? undefined : piece.getContextInfo?.().version === undefined ? plain : renewed;
  if (request.do === "event") {
    const event = piece.triggers?.()[request.event];
    if (!event) throw new Refusal("wrong-input", "The app has no such event.");
    return runEvent(event, given, request);
  }
  if (request.do === "choices") {
    const asked = request.of === "event" ? piece.triggers?.()[request.action] : piece.actions()[request.action];
    if (!asked) throw new Refusal("wrong-input", `The app has no such ${request.of ?? "action"}.`);
    const prop = asked.props[request.field];
    const context = { ...contextOf(given, {}, [], asked.name), searchValue: request.search };
    if (prop?.type === "DYNAMIC" && prop.props) {
      const fields = await prop.props({ ...request.input, auth: given }, context);
      return { do: "choices", choices: Object.entries(fields).map(([name, field]) => ({ label: field.displayName ?? name, value: { name, required: Boolean(field.required), ...schemaOfProp(field, name) } })) };
    }
    if (typeof prop?.options !== "function") throw new Refusal("wrong-input", `"${request.field}" has no choices to look up.`);
    const state = await prop.options({ ...request.input, auth: given }, context);
    if (!state.options?.length && state.placeholder) throw new Refusal("wrong-input", state.placeholder);
    return { do: "choices", choices: (state.options ?? []).map(({ label, value }) => ({ label, value })) };
  }

  const action = piece.actions()[request.action];
  if (!action) throw new Refusal("wrong-input", "The app has no such action.");
  const kept: WireFile[] = [];
  const files = new Map(request.files.map((file) => [file.ref, file]));
  const context = contextOf(given, {}, kept, action.name);
  context.propsValue = request.raw ? await preparedRaw(action, request.input, given, context) : prepared(action.props, request.input, files);
  const output = bounded(settled(await action.run(context), kept));
  const refused = refusedInside(output);
  if (refused) return { do: "failed", why: "signed-out", message: refused };
  return { do: "run", ok: true, output, files: kept };
}

async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const request = JSON.parse(Buffer.concat(chunks).toString("utf8")) as RunnerInput;
  const access = "access" in request ? request.access : {}, secrets = secretsOf(access);
  const secretPath = request.do === "event" && request.address ? [request.address.split("/").at(-1)!] : [];
  let done = false;
  const finish = (result: RunnerAnswer) => {
    if (done) return;
    done = true;
    if (result.do === "failed") result.message = hide(result.message, [...secrets, ...secretPath]).slice(0, MAX_MESSAGE);
    if (result.do === "event") result.items = JSON.parse(hide(JSON.stringify(result.items), secretPath)) as unknown[];
    sayOnStdout(hide(JSON.stringify(result), secrets), () => process.exit(0));
  };
  process.on("uncaughtException", (error) => finish(failureOf(error)));
  process.on("unhandledRejection", (error) => finish(failureOf(error)));
  closeProcess();
  keepCertificateChecks();
  watchTraffic(secrets, request.offLimits, new Set(placesNamedIn(isRecord(access.props) ? access.props : {})));
  try {
    const exported = Object.values(createRequire(import.meta.url)(process.argv[2]!) as Json);
    const piece = exported.find((one) => isRecord(one) && typeof one.actions === "function") as Piece | undefined;
    if (!piece) throw new Refusal("not-started", "The app's package holds no app.");
    finish(await answer(piece, request));
  } catch (error) {
    finish(failureOf(error));
  }
}

void main();
