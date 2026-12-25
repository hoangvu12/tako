// People's views of a bot's browser: GET …/browser/live as server-sent events, POST …/browser/action. Never mix login
// frames into the general events feed, which every device reads.
import type { IncomingMessage, ServerResponse } from "node:http";

import type { BrowserLive } from "../browser-live.ts";
import type { TabAction, TabView } from "../browser/open-browser/device-tab-view.ts";
import type { ClosedBrowser } from "../browser-recent-tabs.ts";
import { requestedSize } from "../browser/viewers/viewport.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

const DEVICE_TAB = /^\/api\/bots\/([\w-]+)\/browser\/(live|action|close)$/;
const LIVE = /^\/api\/bots\/([\w-]+)\/browser\/(live|action)$/;
const RECENT = /^\/api\/bots\/([\w-]+)\/browser\/recent(?:\/(\d{1,2}))?$/;
const CLOSE = /^\/api\/bots\/([\w-]+)\/browser\/close$/;

type Spec = Parameters<BrowserLive["open"]>[0]["spec"];
type Failure = { status: number; error: string };

export interface DeviceTab {
  watch(view: Omit<TabView, "chat">, res: ServerResponse): Promise<void>;
  act(action: Omit<TabAction, "chat">): Promise<unknown>;
  close(): Promise<{ closed: boolean }>;
}

export interface BrowserViewerRouteDeps {
  viewers: Pick<BrowserLive, "open" | "action">;
  /** Who is watching, as a hold of the browser knows them: every view and device of one person shares their hold. */
  person(auth: RequestAuth): string;
  browser(botId: string): Promise<{ botId: string; session: string; spec: Spec } | Failure>;
  /** Hosted workspaces check the member's sign-in again before a view opens. */
  authorize(req: IncomingMessage, auth: RequestAuth): Promise<Failure | null>;
  /** Whether a view opened for `session` still shows the bot's current browser to a live sign-in. */
  current(botId: string, session: string, auth: RequestAuth): boolean;
  /** The chat's tab in the browser open on one of the person's own computers, while it works there; only they see it. */
  deviceTab?(botId: string, threadId: string, auth: RequestAuth): DeviceTab | Failure | null;
  recent?(botId: string): Promise<{ open: boolean; closed: ClosedBrowser | null } | Failure>;
  close?(botId: string): Promise<{ closed: boolean } | Failure>;
}

const ownerOf = (auth: RequestAuth) => (auth.kind === "session" ? auth.session.id : "local-owner");

type RouteArgs = Parameters<RouteHandler>[0];

/** The Computer tab's view of a bot's browser on this computer: open or not, and what it closed with. */
async function recentRoute(deps: BrowserViewerRouteDeps, botId: string, index: string | undefined,
  { req, res, method, auth, json }: Pick<RouteArgs, "req" | "res" | "method" | "auth" | "json">) {
  res.setHeader("cache-control", "no-store");
  if (method !== "GET") return json(res, 405, { error: "method not allowed" });
  const failure = await deps.authorize(req, auth);
  if (failure) return json(res, failure.status, { error: failure.error });
  const state = await deps.recent!(botId);
  if ("error" in state) return json(res, state.status, { error: state.error });
  if (index === undefined) {
    return json(res, 200, { open: state.open, closed: state.closed && { at: state.closed.at,
      tabs: state.closed.tabs.map((tab) => ({ title: tab.title, url: tab.url, image: tab.image !== null })) } });
  }
  const image = state.closed?.tabs[Number(index)]?.image;
  if (!image) return json(res, 404, { error: "That screen is no longer kept." });
  res.writeHead(200, { "content-type": "image/jpeg", "content-length": String(image.length), "x-content-type-options": "nosniff" });
  res.end(image);
}

/** The person closes a bot's browser from its Computer tab. */
async function closeRoute(deps: BrowserViewerRouteDeps, botId: string,
  { req, res, method, auth, json }: Pick<RouteArgs, "req" | "res" | "method" | "auth" | "json">) {
  res.setHeader("cache-control", "no-store");
  if (method !== "POST") return json(res, 405, { error: "method not allowed" });
  const failure = await deps.authorize(req, auth);
  if (failure) return json(res, failure.status, { error: failure.error });
  const result = await deps.close!(botId);
  if ("error" in result) return json(res, result.status, { error: result.error });
  return json(res, 200, result);
}

async function deviceRoute(deps: BrowserViewerRouteDeps, tab: DeviceTab, which: string,
  { req, res, url, method, auth, json, readBody }: Pick<RouteArgs, "req" | "res" | "url" | "method" | "auth" | "json" | "readBody">) {
  const failure = await deps.authorize(req, auth);
  if (failure) return json(res, failure.status, { error: failure.error });
  const owner = ownerOf(auth);
  if (method === "GET" && which === "live") {
    req.socket.setTimeout(0);
    return tab.watch({ owner, person: deps.person(auth), resume: url.searchParams.get("resume"), together: url.searchParams.get("together") === "1" }, res);
  }
  if (method !== "POST" || which === "live") return json(res, 405, { error: "method not allowed" });
  if (which === "close") return json(res, 200, await tab.close());
  const body = await readBody(req, 32_768);
  if (typeof body?.viewerId !== "string") return json(res, 400, { error: "A live browser connection is required." });
  return json(res, 200, await tab.act({ owner, viewerId: body.viewerId, body }));
}

export function createBrowserViewerRoutes(deps: BrowserViewerRouteDeps): RouteHandler {
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    const onDevice = DEVICE_TAB.exec(path), threadId = onDevice && url.searchParams.get("threadId");
    const tab = threadId ? deps.deviceTab?.(onDevice[1]!, threadId, auth) : null;
    if (tab) {
      res.setHeader("cache-control", "no-store");
      return "error" in tab ? json(res, tab.status, { error: tab.error }) : deviceRoute(deps, tab, onDevice![2]!, { req, res, url, method, auth, json, readBody });
    }
    const recent = RECENT.exec(path);
    if (recent && deps.recent) return recentRoute(deps, recent[1]!, recent[2], { req, res, method, auth, json });
    const close = CLOSE.exec(path);
    if (close && deps.close) return closeRoute(deps, close[1]!, { req, res, method, auth, json });
    const live = LIVE.exec(path);
    if (!live) return PASS;
    const botId = live[1]!, which = live[2]!;
    res.setHeader("cache-control", "no-store");
    const browser = await deps.browser(botId);
    if ("error" in browser) return json(res, browser.status, { error: browser.error });
    // discovery may outlast revocation; never open a replacement on the earlier authorization.
    const failure = await deps.authorize(req, auth);
    if (failure) return json(res, failure.status, { error: failure.error });
    const owner = ownerOf(auth);
    const isCurrent = () => deps.current(browser.botId, browser.session, auth);

    if (method === "GET" && which === "live") {
      req.socket.setTimeout(0);
      const size = requestedSize(Number(url.searchParams.get("width")), Number(url.searchParams.get("height")));
      return await deps.viewers.open({ botId: browser.botId, session: browser.session, spec: browser.spec, owner, person: deps.person(auth), isCurrent, res, resume: url.searchParams.get("resume"), size, together: url.searchParams.get("together") === "1" });
    }
    if (method === "POST" && which === "action") {
      const body = await readBody(req, 32_768);
      if (!isCurrent()) return json(res, 409, { error: "This browser session changed. Reopen the browser panel." });
      if (typeof body?.viewerId !== "string") return json(res, 400, { error: "A live browser connection is required." });
      return json(res, 200, await deps.viewers.action({ viewerId: body.viewerId, botId: browser.botId, owner, body }));
    }
    return json(res, 405, { error: "method not allowed" });
  };
}
