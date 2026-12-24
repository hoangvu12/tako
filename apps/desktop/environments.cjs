// A remote's session credential is the HttpOnly cookie /pair set, held by Chromium's cookie jar, never by this file.
const LOCAL_ID = "local";
const MAX_NAME = 60;
/** A saved server's colour: one of these names, never a value a page could style with. The renderer maps each to its skin's tone. */
const ENTRY_COLORS = Object.freeze(["blue", "teal", "purple", "orange", "red", "yellow"]);
const cleanColor = (value) => (ENTRY_COLORS.includes(value) ? value : null);
function normalizeOrigin(input) {
  if (typeof input !== "string") return null;
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  return url.origin;
}

function parsePairingLink(input) {
  const origin = normalizeOrigin(input);
  if (!origin) return null;
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  // A code travels in the hash only: a query string reaches server logs.
  if (url.searchParams.has("code")) return null;
  const code = /(?:^|[#&])code=([^&]+)/.exec(url.hash)?.[1] ?? null;
  const isPairPage = url.pathname === "/pair" || url.pathname === "/pair/";
  if (code && !isPairPage) return null;
  try {
    return { origin, code: code ? decodeURIComponent(code) : null, url: code ? `${origin}/pair#code=${code}` : origin };
  } catch {
    return null;
  }
}

function parseHostedWorkspaceLink(input) {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (!text || /[\s\\]/.test(text)) return null;
  try {
    // a bare loopback address is an SSH tunnel, which speaks plain http
    const scheme = /^(?:localhost|127\.0\.0\.1|\[::1\])(?:[:/]|$)/i.test(text) ? "http" : "https";
    const url = new URL(text.includes("://") ? text : `${scheme}://${text}`);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return null;
    if (url.username || url.password || url.search || !["/", "/pair", "/pair/"].includes(url.pathname)) return null;
    if (!loopback && !url.hostname.includes(".")) return null;
    const parsed = parsePairingLink(url.href);
    if (!parsed || (url.hash && (!parsed.code || !/^[A-Z0-9-]{12,16}$/i.test(parsed.code)))) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** `origin` is this app's own server: what `tako pair` prints as "this computer" on a server without a public
 * address names port 8799 there, which here is this app, so it is never added as another place. */
function isThisAppsServer(origin, port) {
  try {
    const url = new URL(origin);
    return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && Number(url.port || (url.protocol === "https:" ? 443 : 80)) === Number(port);
  } catch {
    return false;
  }
}

/** Remote renderers learn only their current workspace, never the local list. */
function workspaceSummary(state) {
  const active = activeEnvironment(state);
  if (!active) return { local: true, name: "This computer" };
  return { local: false, name: active.name, origin: active.origin, ...(cleanColor(active.color) ? { color: active.color } : {}) };
}

function workspaceWindowTitle(state, companion) {
  if (companion) return `Tako · Connected to: ${companion.serverName} (${new URL(companion.endpoint).host})`;
  const remote = activeEnvironment(state);
  return remote ? `Tako · Hosted: ${remote.name} (${new URL(remote.origin).host})` : "Tako";
}

/** Switching is a main-process action; a cloud page must not navigate itself onto the local bridge. */
function workspaceNavigationAllowed(url, state, localOrigin) {
  try {
    return new URL(url).origin === (activeEnvironment(state)?.origin ?? localOrigin);
  } catch {
    return false;
  }
}

/** Only the main window's main frame; being embedded in a saved server grants no host authority. `screens`: paths of this
 * app's own page that count too while a server is chosen (its screens for a place the window can't show). */
function workspaceSenderAllowed(event, contents, state, localOrigin, screens = []) {
  if (!contents || event?.sender !== contents || event?.senderFrame !== contents.mainFrame) return false;
  try {
    if (workspaceNavigationAllowed(event.senderFrame.url, state, localOrigin)) return true;
    const at = new URL(event.senderFrame.url);
    return at.origin === localOrigin && screens.includes(at.pathname);
  } catch {
    return false;
  }
}

/** Native menu choices, never renderer-supplied destinations or callbacks. `kindIcon`: a template icon per kind of place,
 * used where main has them (macOS); `iconFor`: else a saved colour's small dot. Windows and Linux size a row by its label
 * alone and clip a sublabel, so only macOS gets one. */
function workspaceMenuTemplate(state, { onSwitch, onConnect, onForget, iconFor = null, kindIcon = null, platform = null }) {
  const active = activeEnvironment(state);
  const icon = (kind, color) => {
    const drawn = kindIcon ? kindIcon(kind) : iconFor && cleanColor(color) ? iconFor(color) : null;
    return drawn ? { icon: drawn } : {};
  };
  return [
    { id: "workspace-local", label: platform === "darwin" ? "This Mac" : "This computer", type: "radio", checked: !active, ...icon("computer", state.localColor), click: () => onSwitch(LOCAL_ID) },
    ...state.environments.map((entry) => ({
      id: `workspace-${entry.id}`, label: entry.name,
      ...(platform === "darwin" ? { sublabel: `Your server · ${new URL(entry.origin).host}` } : {}),
      ...icon("server", entry.color), type: "radio", checked: entry.id === state.activeId, click: () => onSwitch(entry.id),
    })),
    { type: "separator" },
    { id: "workspace-connect", label: "Connect a server…", click: onConnect },
    ...(active ? [{ id: "workspace-forget", label: `Forget “${active.name}”…`, click: () => onForget(active.id) }] : []),
  ];
}

function cleanName(value, fallback) {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, MAX_NAME) : "";
  return name || fallback;
}

function nameFromOrigin(origin) {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

function cleanId(entry) {
  return typeof entry?.id === "string" && /^[\w-]{1,64}$/.test(entry.id) && entry.id !== LOCAL_ID ? entry.id : null;
}

function parseEnvironments(raw) {
  let value;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return { environments: [], activeId: LOCAL_ID };
  }
  const version = value?.version ?? 1;
  if (version !== 1 && version !== 2) return { environments: [], activeId: LOCAL_ID };
  const list = Array.isArray(value?.environments) ? value.environments : [];
  const seen = new Set();
  const environments = [];
  for (const entry of list) {
    const id = cleanId(entry);
    if (!id || seen.has(id)) continue;
    const origin = normalizeOrigin(entry?.origin);
    if (!origin || (entry?.kind !== undefined && entry.kind !== "remote") || entry.home || entry.cloud || entry.team || seen.has(origin)) continue;
    seen.add(id);
    seen.add(origin);
    const color = cleanColor(entry?.color);
    environments.push({ id, kind: "remote", name: cleanName(entry?.name, nameFromOrigin(origin)), origin, ...(entry?.microphone === true ? { microphone: true } : {}), ...(color ? { color } : {}) });
  }
  const activeId = typeof value?.activeId === "string" && environments.some((e) => e.id === value.activeId) ? value.activeId : LOCAL_ID;
  const localColor = cleanColor(value?.localColor);
  return { environments, activeId, ...(localColor ? { localColor } : {}) };
}

/** `localColor`: This computer's own colour, which has no entry in the list; absent for none. */
function serializeEnvironments(state) {
  const localColor = cleanColor(state.localColor);
  return JSON.stringify({ version: 2, environments: state.environments, activeId: state.activeId, ...(localColor ? { localColor } : {}) }, null, 2) + "\n";
}

function withEnvironment(state, input, makeId) {
  const origin = normalizeOrigin(input?.origin);
  if (!origin) return state;
  const existing = state.environments.find((e) => e.origin === origin);
  if (existing) {
    const name = cleanName(input?.name, existing.name);
    const environments = state.environments.map((e) => (e === existing ? { ...e, kind: "remote", name } : e));
    return { ...state, environments };
  }
  const id = makeId();
  const environments = [...state.environments, { id, kind: "remote", name: cleanName(input?.name, nameFromOrigin(origin)), origin }];
  return { ...state, environments };
}

/** One place's colour as the person chose it, or none (`color` null): a saved place's, or This computer's (LOCAL_ID).
 * A colour this app doesn't draw changes nothing. The same state when it is that colour already. */
function withPlaceColor(state, id, color) {
  const existing = savedPlace(state, id);
  if (!existing || (color !== null && !cleanColor(color)) || (cleanColor(existing.color) ?? null) === color) return state;
  if (id === LOCAL_ID) {
    const { localColor: _old, ...rest } = state;
    return color ? { ...rest, localColor: color } : rest;
  }
  const { color: _old, ...rest } = existing;
  const next = color ? { ...rest, color } : rest;
  return { ...state, environments: state.environments.map((entry) => (entry === existing ? next : entry)) };
}

/** The place `id` names (the one on screen by default): a saved entry, or This computer as one, named and coloured. */
function savedPlace(state, id = state.activeId) {
  if (id === LOCAL_ID) return { id: LOCAL_ID, kind: "local", name: "This computer", ...(cleanColor(state.localColor) ? { color: state.localColor } : {}) };
  return state.environments.find((entry) => entry.id === id) ?? null;
}

function withoutEnvironment(state, id) {
  const environments = state.environments.filter((e) => e.id !== id);
  return { ...state, environments, activeId: state.activeId === id ? LOCAL_ID : state.activeId };
}

function withMicrophone(state, id) {
  if (!state.environments.some((e) => e.id === id)) return state;
  return { ...state, environments: state.environments.map((e) => (e.id === id ? { ...e, microphone: true } : e)) };
}

function withActive(state, id) {
  if (id !== LOCAL_ID && !state.environments.some((e) => e.id === id)) return state;
  return { ...state, activeId: id };
}

function activeEnvironment(state) {
  return state.environments.find((e) => e.id === state.activeId) ?? null;
}

function allowedOrigins(state, localOrigin) {
  return new Set([localOrigin, ...state.environments.map((e) => e.origin)]);
}

module.exports = {
  ENTRY_COLORS,
  LOCAL_ID,
  activeEnvironment,
  allowedOrigins,
  normalizeOrigin,
  parseEnvironments,
  parsePairingLink,
  parseHostedWorkspaceLink,
  isThisAppsServer,
  savedPlace,
  serializeEnvironments,
  withActive,
  withEnvironment,
  withPlaceColor,
  withMicrophone,
  withoutEnvironment,
  workspaceMenuTemplate,
  workspaceNavigationAllowed,
  workspaceSenderAllowed,
  workspaceSummary,
  workspaceWindowTitle,
};
