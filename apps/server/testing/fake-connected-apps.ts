// A loopback stand-in for Composio's project API (DUSK_COMPOSIO_API): one Tool Router Session, its connected accounts, and
// the Session's MCP endpoint, which answers the Google tools the way Composio's multi-execute tool does, as the default
// connected account.
import { createServer } from "node:http";

import { CALENDAR_LIST_TOOL, CALENDARS_TOOL, GMAIL_FETCH_TOOL, GMAIL_MESSAGE_TOOL, GMAIL_PROFILE_TOOL, GMAIL_THREAD_TOOL } from "../connected-reads.ts";

export interface FakeConnectedApps {
  url: string;
  apiKey: string;
  connected: Record<string, boolean>;
  address: string;
  /** Google Calendar event resources of the primary calendar. */
  events: unknown[];
  /** Composio GMAIL_FETCH_EMAILS messages. */
  emails: unknown[];
  calendars: unknown[];
  /** A thread's messages by thread id; unset, the inbox entries with that thread id. */
  threads: Record<string, unknown[]>;
  /** While set, every Gmail tool answers with this error, as Composio passes Google's on. */
  gmailError?: string;
  /** Every tool call that reached the service, with its arguments and the whole multi-execute item. */
  calls: Array<{ tool: string; arguments: unknown; item: Record<string, unknown> }>;
  close(): Promise<void>;
}

type Frame = { id?: unknown; method?: string; params?: { name?: string; arguments?: { tools?: Array<Record<string, unknown>> } } };

class ToolFailure extends Error {}
// Google's own answer for a message that is gone, as Composio passes it on.
const NOT_FOUND = "Requested entity was not found.";
const SESSION_ID = "trs_fake_connected_apps";
const MCP_PATH = `/tool_router/${SESSION_ID}/mcp`;
const field = (value: unknown, name: string): unknown => (value && typeof value === "object" ? (value as Record<string, unknown>)[name] : undefined);

export async function startFakeConnectedApps(): Promise<FakeConnectedApps> {
  const fake: Omit<FakeConnectedApps, "url" | "apiKey" | "close"> = {
    connected: { gmail: true, googlecalendar: true }, address: "me@example.test", events: [], emails: [], calls: [], threads: {},
    calendars: [{ id: "me@example.test", primary: true, accessRole: "owner", selected: true }],
  };

  function answer(slug: string, args: unknown): unknown {
    if (slug.startsWith("GMAIL_") && fake.gmailError) throw new ToolFailure(fake.gmailError);
    if (slug === CALENDAR_LIST_TOOL) return { items: fake.events };
    if (slug === CALENDARS_TOOL) return { items: fake.calendars };
    if (slug === GMAIL_FETCH_TOOL) {
      const after = Number(/after:(\d+)/.exec(String(field(args, "query")))?.[1] ?? 0) * 1000;
      return { messages: fake.emails.filter((message) => Date.parse(String(field(message, "messageTimestamp"))) >= after) };
    }
    if (slug === GMAIL_PROFILE_TOOL) return { emailAddress: fake.address };
    if (slug === GMAIL_MESSAGE_TOOL) {
      const message = fake.emails.find((one) => field(one, "messageId") === field(args, "message_id"));
      if (!message) throw new ToolFailure(NOT_FOUND);
      return message;
    }
    if (slug === GMAIL_THREAD_TOOL) {
      const threadId = field(args, "thread_id");
      return { messages: fake.threads[String(threadId)] ?? fake.emails.filter((message) => field(message, "threadId") === threadId) };
    }
    return { id: `fake-${slug.toLowerCase()}` };
  }

  const apiKey = "ak_fake_connected_apps";
  let origin = "";
  let userId = "";
  const connectedSlugs = () => Object.keys(fake.connected).filter((slug) => fake.connected[slug]);
  const session = () => ({ session_id: SESSION_ID, mcp: { type: "http", url: `${origin}${MCP_PATH}` }, config: { user_id: userId, multi_account: { enable: true } } });

  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    res.setHeader("content-type", "application/json");
    const path = new URL(req.url ?? "/", "http://fake").pathname;
    if (req.headers["x-api-key"] !== apiKey) {
      res.statusCode = 401;
      return res.end(JSON.stringify({ error: { message: "invalid project key" } }));
    }
    if (req.method === "GET" && path === "/auth_configs") return res.end(JSON.stringify({ items: [] }));
    if (req.method === "GET" && path === "/connected_accounts") {
      return res.end(JSON.stringify({ items: connectedSlugs().map((slug) => ({ id: `ca_${slug}`, status: "ACTIVE", toolkit: { slug } })) }));
    }
    if (req.method === "POST" && path === "/tool_router/session") {
      userId = String((JSON.parse(raw) as { user_id?: unknown }).user_id ?? "");
      res.statusCode = 201;
      return res.end(JSON.stringify(session()));
    }
    if (req.method === "GET" && path === `/tool_router/session/${SESSION_ID}` && userId) return res.end(JSON.stringify(session()));
    if (req.method === "GET" && path === `/tool_router/session/${SESSION_ID}/toolkits`) {
      return res.end(JSON.stringify({ items: connectedSlugs().map((slug) => ({ slug, connected_account: { id: `ca_${slug}`, status: "ACTIVE" } })) }));
    }
    if (req.method === "POST" && path === MCP_PATH) {
      const body = (raw ? JSON.parse(raw) : {}) as Frame;
      if (body.method === "initialize") {
        res.setHeader("mcp-session-id", "fake-session");
        return res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "fake-connected-apps", version: "1" } } }));
      }
      if (body.method === "notifications/initialized") {
        res.statusCode = 202;
        return res.end();
      }
      if (body.method === "tools/list") {
        return res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { tools: [{ name: "COMPOSIO_MULTI_EXECUTE_TOOL", description: "Run app tools", inputSchema: { type: "object" } }] } }));
      }
      if (body.method === "tools/call") {
        const item = body.params?.name === "COMPOSIO_MULTI_EXECUTE_TOOL" ? body.params.arguments?.tools?.[0] ?? {} : { tool_slug: body.params?.name, arguments: body.params?.arguments };
        const slug = String(item.tool_slug ?? "");
        fake.calls.push({ tool: slug, arguments: item.arguments, item });
        let response: { successful: boolean; data: unknown; error: string | null };
        try {
          response = { successful: true, data: answer(slug, item.arguments), error: null };
        } catch (error) {
          if (!(error instanceof ToolFailure)) throw error;
          response = { successful: false, data: null, error: error.message };
        }
        const text = JSON.stringify({ successful: true, data: { results: [{ tool_slug: slug, response }] }, error: null });
        return res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text }] } }));
      }
      return res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }));
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "fake connected apps: unknown path" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return Object.assign(fake, {
    url: origin,
    apiKey,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  });
}
