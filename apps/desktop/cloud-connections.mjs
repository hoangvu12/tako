import { cloudSealer } from "./cloud-seal.mjs";

const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const sentence = (value) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 300) : null);
const pick = (source, names) => Object.fromEntries(names.filter((name) => source[name] !== undefined && source[name] !== null).map((name) => [name, source[name]]));
const ID = /^(?:mcp:[a-z][a-z0-9_-]{0,31}|key:\w{1,40}|composio|email)$/u;
const ENVIRONMENT = /^[\w-]{1,128}$/u;
const SLUG = /^[a-z0-9_][a-z0-9_-]{0,80}$/u;
const ENGINE = /^[\w.:-]{1,128}$/u;
const LAUNCHER = /^[a-z0-9._+-]{1,40}$/u;
const DIGEST = /^[0-9a-f]{64}$/u;
const KINDS = new Set(["mcp", "key", "composio", "email"]);
/** Keys first, so the engines they run are ready before anything that follows them; connected apps last. */
const ORDER = { key: 0, mcp: 1, email: 2, composio: 3 };
const MCP_FIELDS = ["command", "args", "env", "type", "url", "headers", "oauth", "resultBudget", "enabled", "runsOn"];
const ENGINE_WAIT_MS = 10_000;

export class ConnectionMoveError extends Error {
  constructor(code, message, final = false) {
    super(message);
    this.name = "ConnectionMoveError";
    this.code = code;
    this.final = final;
  }
}

/** A server's answer to GET /api/cloud-connections, kept to its known shape; null when it is not one. */
export function parseConnections(value) {
  if (!record(value) || !Array.isArray(value.connections) || !record(value.computer)) return null;
  const { environmentId, label } = value.computer;
  if (typeof environmentId !== "string" || !ENVIRONMENT.test(environmentId) || typeof label !== "string" || !label.trim()) return null;
  const strings = (list, pattern, max) => (Array.isArray(list) ? [...new Set(list.filter((entry) => typeof entry === "string" && pattern.test(entry)))].slice(0, max) : []);
  const connections = value.connections.filter((item) => record(item) && typeof item.id === "string" && ID.test(item.id) && KINDS.has(item.kind)
    && item.id.split(":")[0] === item.kind && typeof item.label === "string" && item.label.trim())
    .slice(0, 200).map((item) => ({
      id: item.id, kind: item.kind, label: item.label.trim().slice(0, 120),
      ...(item.runsHere === true ? { runsHere: true } : {}),
      ...(typeof item.launcher === "string" && LAUNCHER.test(item.launcher) ? { launcher: item.launcher } : {}),
      ...(Array.isArray(item.for) ? { for: strings(item.for, ENGINE, 20) } : {}),
      ...(item.signIn === true ? { signIn: true } : {}),
      ...(typeof item.account === "string" && item.account.length <= 120 ? { account: item.account } : {}),
    }));
  return { computer: { environmentId, label: label.trim().slice(0, 120) }, connections, engines: strings(value.engines, ENGINE, 200), commands: strings(value.commands, LAUNCHER, 40) };
}

/** This computer's connections, by name only, and the computer they are on. */
export async function collectConnections(local) {
  const listed = parseConnections(await local.json("/api/cloud-connections").catch(() => null));
  if (!listed) throw new ConnectionMoveError("local", "Takodachi on this computer did not list its apps and keys. Try again in a moment.");
  return { computer: listed.computer, connections: listed.connections };
}

function refused(answer, fallback) {
  if (answer.status === 401) return new ConnectionMoveError("refused", "The other computer did not let this app make the change. Connect to it again in this app, then try again.");
  const said = sentence(answer.body?.error);
  return new ConnectionMoveError("refused", said ? `The other computer said: ${said}` : fallback, answer.status === 400 || answer.status === 403);
}

async function secrets(local, item) {
  const answer = await local.handoff({ kind: "connection", id: item.id }).catch(() => null);
  if (!record(answer?.connection)) throw new ConnectionMoveError("local", `${item.label} could not be read on this computer.`);
  return { connection: answer.connection, ...(typeof answer.digest === "string" && DIGEST.test(answer.digest) ? { digest: answer.digest } : {}) };
}

async function runningEngines(target, engines, waitMs, cloud) {
  for (const started = Date.now(); ; await new Promise((resolve) => setTimeout(resolve, 500))) {
    const answer = await target.call("GET", "/api/cloud-connections").catch(() => null);
    const read = answer?.ok ? parseConnections(answer.body) : null;
    if (read) cloud = read;
    if ([...engines].every((engine) => cloud.engines.includes(engine)) || Date.now() - started >= waitMs) return cloud;
  }
}

const signInRoute = (item) => `/api/cloud-connections/mcp/${item.id.slice("mcp:".length)}/sign-in`;

async function sendAgain(local, target, item, onCloud) {
  const fresh = await secrets(local, item).catch(() => null);
  const signIn = fresh?.connection.mcp?.signIn;
  if (!record(signIn) || !fresh.digest) return null;
  const answer = await target.call("PUT", `${signInRoute(item)}?replaces=${onCloud}`, signIn).catch(() => null);
  return answer?.ok && answer.body?.adopted === true ? fresh.digest : null;
}

async function letGo(local, target, item, digest) {
  let onCloud = digest;
  for (let tries = 0; tries < 3 && onCloud; tries++) {
    const answer = await local.handoff({ kind: "connection-release", id: item.id, digest: onCloud }).catch(() => null);
    if (answer?.release?.released === true) return { released: true };
    if (answer?.release?.changed !== true) break;
    onCloud = await sendAgain(local, target, item, onCloud);
  }
  return { released: false, digest: onCloud ?? digest };
}

export async function adoptComposioId(target, { local, here, there }) {
  if (here.account && there?.account === here.account) return { shared: true };
  const listed = await local.json("/api/connectors/connected").catch(() => null);
  const apps = Object.entries(record(listed?.services) ? listed.services : {}).filter(([slug, state]) => SLUG.test(slug) && record(state) && state.connected === true)
    .map(([slug]) => slug).slice(0, 200);
  const own = (await secrets(local, here)).connection.composio;
  if (!record(own) || typeof own.apiKey !== "string" || typeof own.userId !== "string") throw new ConnectionMoveError("local", "This computer's connected apps could not be read.");
  const answer = await target.call("POST", "/api/cloud-connections/connected-apps", { apiKey: own.apiKey, userId: own.userId, apps });
  if (!answer.ok) throw refused(answer, "The other computer did not take this computer's connected apps.");
  if (answer.body?.shared === true) return { shared: true };
  return { kept: true, missing: Array.isArray(answer.body?.missing) ? answer.body.missing.filter((slug) => typeof slug === "string" && SLUG.test(slug)) : [] };
}

export async function sendConnections(collected, target, { local, release = true, signIns = true, waitMs = ENGINE_WAIT_MS, onProgress = () => {} } = {}) {
  const answer = await target.call("GET", "/api/cloud-connections").catch(() => null);
  if (answer?.status === 404) throw new ConnectionMoveError("outdated", "The other computer runs an older version of Takodachi, so it can't take this computer's apps and keys. Update it there.");
  let cloud = answer?.ok ? parseConnections(answer.body) : null;
  if (!cloud) throw new ConnectionMoveError("unreachable", "The other computer did not answer. Try again in a moment.");
  const result = { moved: [], runsHere: [], kept: [], missing: [], failed: [], release: [], later: [] };
  const done = (item) => result.moved.push({ id: item.id, label: item.label });
  const sealer = cloudSealer(target);

  async function moveSignIn(item, signIn, digest) {
    const put = await target.call("PUT", signInRoute(item), signIn);
    if (!put.ok) throw refused(put, `The other computer did not take ${item.label}'s sign-in.`);
    if (put.body?.kept === true) return void result.kept.push({ id: item.id, label: item.label });
    if (!digest) return;
    const outcome = release ? await letGo(local, target, item, digest) : { released: false, digest };
    if (!outcome.released) result.release.push({ id: item.id, label: item.label, digest: outcome.digest });
  }

  const steps = {
    async key(item) {
      const { connection } = await secrets(local, item);
      if (!record(connection.config)) throw new ConnectionMoveError("local", `${item.label} could not be read on this computer.`);
      const saved = await sealer.config("PATCH", connection.config);
      if (!saved.ok) throw refused(saved, `The other computer did not take the ${item.label} key.`);
      done(item);
    },
    async mcp(item) {
      const { connection, digest } = await secrets(local, item);
      const { name, server, signIn } = record(connection.mcp) ? connection.mcp : {};
      if (typeof name !== "string" || !record(server)) throw new ConnectionMoveError("local", `${item.label} could not be read on this computer.`);
      const { enabled, runsOn: marked, ...definition } = pick(server, MCP_FIELDS);
      const missing = item.launcher && !cloud.commands.includes(item.launcher) ? item.launcher : null;
      const runsOn = record(marked) ? marked : item.runsHere || missing ? collected.computer : null;
      let saved;
      if (cloud.connections.some((theirs) => theirs.id === item.id)) {
        saved = await target.call("PUT", `/api/mcp/servers/${name}`, { ...definition, enabled: enabled === true, runsOn });
      } else {
        saved = await target.call("POST", "/api/mcp/servers", { name, ...definition, ...(runsOn ? { runsOn } : {}) });
        if (saved.ok && enabled === true) saved = await target.call("PATCH", `/api/mcp/servers/${name}`, { enabled: true });
      }
      if (!saved.ok) throw refused(saved, `The other computer did not take ${item.label}.`);
      if (runsOn) return void result.runsHere.push({ id: item.id, label: item.label, ...(missing && !item.runsHere && !record(marked) ? { needs: missing } : {}), ...(enabled === true ? {} : { off: true }) });
      done(item);
      if (record(signIn)) {
        if (!digest) throw new ConnectionMoveError("local", `${item.label}'s sign-in could not be read on this computer.`);
        if (!signIns) return void result.later.push({ id: item.id, label: item.label });
        await moveSignIn(item, signIn, digest);
      }
    },
    async email(item) {
      const accounts = (await secrets(local, item)).connection.email;
      if (!Array.isArray(accounts)) throw new ConnectionMoveError("local", "The mailboxes could not be read on this computer.");
      const answer = await target.call("PUT", "/api/cloud-connections/email", { accounts });
      if (answer.status === 404) throw new ConnectionMoveError("outdated", "The other computer can't take your mailboxes yet. Connect them there under Connected apps.", true);
      if (!answer.ok) throw refused(answer, "The other computer did not take your mailboxes.");
      done(item);
    },
    async composio(item) {
      const outcome = await adoptComposioId(target, { local, here: item, there: cloud.connections.find((theirs) => theirs.id === "composio") ?? null });
      if (outcome.kept) {
        result.kept.push({ id: item.id, label: item.label });
        result.missing.push(...outcome.missing.map((slug) => ({ slug })));
      } else done(item);
    },
  };

  const items = [...collected.connections].sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  const engines = new Set();
  let count = 0;
  for (const item of items) {
    if (item.kind !== "key" && engines.size) {
      cloud = await runningEngines(target, engines, waitMs, cloud);
      engines.clear();
    }
    try {
      await steps[item.kind](item);
      if (item.kind === "key") for (const engine of item.for ?? []) if (!cloud.engines.includes(engine)) engines.add(engine);
    } catch (error) {
      result.failed.push({ id: item.id, label: item.label, message: sentence(error?.message) ?? `${item.label} did not move.`, final: error?.final === true });
    }
    onProgress({ done: ++count, total: items.length, label: item.label });
  }
  if (engines.size) await runningEngines(target, engines, waitMs, cloud);
  return result;
}

export async function releaseConnections(pending, { local, target }) {
  const held = [];
  for (const entry of pending) {
    if (!record(entry) || typeof entry.id !== "string" || !ID.test(entry.id) || typeof entry.digest !== "string" || !DIGEST.test(entry.digest)) continue;
    const item = { id: entry.id, kind: entry.id.startsWith("mcp:") ? "mcp" : entry.id, label: typeof entry.label === "string" ? entry.label : entry.id };
    const outcome = await letGo(local, target, item, entry.digest);
    if (!outcome.released) held.push({ id: item.id, label: item.label, digest: outcome.digest });
  }
  return held;
}
