// A scripted workspace for the task-fidelity eval: the system prompt a turn would get, built from the same builders the
// server uses, the tools that turn would see, and mocked answers for every tool, so no real app is ever reached.
import { withTakoTools } from "../browser/offered-tools.ts";
import { BUILT_IN_BROWSER_SYSTEM_PROMPT } from "../browser-engine.ts";
import { surfacePrompt } from "../surface.ts";
import {
  botPersona, buildSystemPrompt, computerPrompt, connectedAppsPrompt, CREDENTIAL_PROMPT, JUST_DO_IT_PROMPT, LONG_COMMANDS_PROMPT,
  userProfileSystemPrompt, CARD_PROMPT, workspacePrompt, type PromptPart,
} from "../system-prompt.ts";
import { APP_TOOLS } from "../app-door/tools.ts";
import { plainToolEntries } from "../app-door/plain-tools.ts";

export type Family = "connector" | "browser" | "computer" | "web" | "files" | "shell" | "tako";
export type Slack = "connected" | null;

export interface Channel { id: string; name: string }
export interface Person { id: string; name: string; email: string }
export interface Email { id: string; thread: string; from: string; subject: string; body: string }

export interface World {
  slack: Slack;
  /** connected apps, by id */
  apps: string[];
  browser: boolean;
  computer: "local" | null;
  fullAccess?: boolean;
  /** what the bot knows about the person, as About the user holds it */
  about?: string;
  /** earlier messages in this chat, oldest first */
  history?: Array<{ role: "user" | "assistant"; text: string }>;
  channels?: Channel[];
  people?: Person[];
  channelMessages?: Record<string, string[]>;
  emails?: Email[];
  events?: string[];
  sheet?: { rows: Record<string, string>[]; pageSize?: number; signedIn: boolean };
  /** files the person has, by path, for the file tools */
  files?: Record<string, string>;
  /** what session_search answers */
  recall?: string;
  /** apps on the computer, for the screen tools */
  desktopApps?: string[];
}

export interface Tool { name: string; description: string; input_schema: Record<string, unknown> }

const SCHEMA = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
const str = (description: string) => ({ type: "string", description });

/** The engine's own tools, as Claude Code offers them. */
const ENGINE_TOOLS: Tool[] = [
  { name: "Bash", description: "Run a shell command on the person's computer and return its output.", input_schema: SCHEMA({ command: str("The command") }, ["command"]) },
  { name: "Read", description: "Read a file from the person's computer by absolute path.", input_schema: SCHEMA({ file_path: str("Absolute path") }, ["file_path"]) },
  { name: "Glob", description: "Find files by glob pattern, such as **/*.md.", input_schema: SCHEMA({ pattern: str("Glob pattern"), path: str("Folder to search") }, ["pattern"]) },
  { name: "Grep", description: "Search file contents with a regular expression.", input_schema: SCHEMA({ pattern: str("Regex"), path: str("Folder") }, ["pattern"]) },
  { name: "Write", description: "Write a file in your working folder.", input_schema: SCHEMA({ file_path: str("Absolute path"), content: str("Content") }, ["file_path", "content"]) },
  { name: "WebSearch", description: "Search the web.", input_schema: SCHEMA({ query: str("Query") }, ["query"]) },
  { name: "WebFetch", description: "Fetch a web page as text.", input_schema: SCHEMA({ url: str("URL") }, ["url"]) },
];

const TAKO_TOOLS: Tool[] = [
  { name: "set_status", description: "Set the one-line status the person sees while you work.", input_schema: SCHEMA({ text: str("Status") }, ["text"]) },
  { name: "session_search", description: "Search this person's earlier chats and your notes.", input_schema: SCHEMA({ query: str("Words to look for") }, ["query"]) },
  { name: "memory_update", description: "Remember, correct or forget a fact about the person.", input_schema: SCHEMA({ action: str("add, replace or remove"), text: str("The fact") }, ["action", "text"]) },
  { name: "ask_user", description: "Ask the person a question and wait for their answer.", input_schema: SCHEMA({ question: str("The question"), choices: { type: "array", items: { type: "string" } } }, ["question"]) },
  { name: "show_ui", description: "Show the person a card to fill in, tick or tap in the chat.", input_schema: SCHEMA({ components: { type: "array", items: { type: "object" }, description: "The card's components" } }, ["components"]) },
  { name: "attach_file", description: "Attach a file you made to the chat.", input_schema: SCHEMA({ path: str("Path") }, ["path"]) },
  { name: "request_sign_in", description: "Post a card asking the person to sign in to a site where you work.", input_schema: SCHEMA({ site: str("Site"), reason: str("Why") }, ["site"]) },
];

const AGENT_BROWSER_TOOLS = [
  { name: "agent_browser_open", description: "Open an address in your browser and return the page's snapshot.", inputSchema: SCHEMA({ url: str("The address") }, ["url"]) },
  { name: "agent_browser_snapshot", description: "Read the page's accessibility tree, with a ref for each element.", inputSchema: SCHEMA({}) },
  { name: "agent_browser_click", description: "Click an element of the page.", inputSchema: SCHEMA({ selector: str("A ref such as @e12, or a CSS selector") }, ["selector"]) },
  { name: "agent_browser_fill", description: "Clear a field and fill in text.", inputSchema: SCHEMA({ selector: str("A ref or a CSS selector"), text: str("Text") }, ["selector", "text"]) },
  { name: "agent_browser_press", description: "Press a key, such as Enter.", inputSchema: SCHEMA({ key: str("Key") }, ["key"]) },
  { name: "agent_browser_select", description: "Choose an option of a dropdown.", inputSchema: SCHEMA({ selector: str("A ref or a CSS selector"), values: { type: "array", items: { type: "string" } } }, ["selector", "values"]) },
  { name: "agent_browser_get_text", description: "Read an element's text.", inputSchema: SCHEMA({ selector: str("A ref or a CSS selector") }, ["selector"]) },
  { name: "agent_browser_screenshot", description: "Take a picture of the page.", inputSchema: SCHEMA({}) },
  { name: "agent_browser_wait_for_text", description: "Wait until the page shows a text.", inputSchema: SCHEMA({ text: str("Text") }, ["text"]) },
];
const BROWSER_TOOLS = (withTakoTools({ tools: AGENT_BROWSER_TOOLS }) as { tools: Parameters<typeof toTool>[0][] }).tools;

/** The person's own screen, as the computer driver offers it. */
const COMPUTER_TOOLS: Tool[] = [
  { name: "list_apps", description: "List apps on this computer and which are running.", input_schema: SCHEMA({}) },
  { name: "launch_app", description: "Open an app on this computer, optionally with urls.", input_schema: SCHEMA({ app: str("App name"), urls: { type: "array", items: { type: "string" } } }, ["app"]) },
  { name: "get_window_state", description: "Read an app window's accessibility tree and screenshot.", input_schema: SCHEMA({ app: str("App name") }, ["app"]) },
  { name: "click", description: "Click an element or a point in an app window.", input_schema: SCHEMA({ app: str("App"), element_token: str("Element"), x: { type: "number" }, y: { type: "number" } }, ["app"]) },
  { name: "type_text", description: "Type text into the focused field of an app window.", input_schema: SCHEMA({ app: str("App"), text: str("Text") }, ["text"]) },
  { name: "press_key", description: "Press a key or shortcut in an app window.", input_schema: SCHEMA({ app: str("App"), key: str("Key") }, ["key"]) },
];

const toTool = (tool: { name: string; description: string; inputSchema: Record<string, unknown> }): Tool => ({ name: tool.name, description: tool.description, input_schema: tool.inputSchema });

const appsIn = (world: World): string[] => [...world.apps, ...(world.slack ? ["slack"] : [])];

export function worldTools(world: World): Tool[] {
  return [
    ...ENGINE_TOOLS, ...TAKO_TOOLS,
    ...(appsIn(world).length ? [...APP_TOOLS, ...plainToolEntries("plain", (app) => world.apps.includes(app))].map(toTool) : []),
    ...(world.browser ? BROWSER_TOOLS.map(toTool) : []),
    ...(world.computer ? COMPUTER_TOOLS : []),
  ];
}

/** The system prompt the turn gets, section by section as the chat turn builds it. */
export function worldPrompt(world: World): string {
  const kind = world.computer;
  const parts: PromptPart[] = [
    { id: "user-profile", label: "About the user", text: userProfileSystemPrompt({ aboutMe: world.about ?? "" }) },
    { id: "shell", label: "Long-running commands", text: LONG_COMMANDS_PROMPT },
    { id: "computer", label: "Computer", text: computerPrompt(kind, undefined, false, world.browser) },
    { id: "plan", label: "Surface", text: surfacePrompt({ computer: kind, browser: world.browser }, { browserInComputerTab: true }) },
    { id: "apps", label: "Connected apps", text: appsIn(world).length ? connectedAppsPrompt({}, world.browser) : "" },
    { id: "browser", label: "Browser", text: world.browser ? BUILT_IN_BROWSER_SYSTEM_PROMPT : "" },
    { id: "credential", label: "Credentials", text: CREDENTIAL_PROMPT + CARD_PROMPT },
    { id: "workspace", label: "Workspace", text: workspacePrompt(false) },
    { id: "just-do-it", label: "Just do it", text: world.fullAccess ? JUST_DO_IT_PROMPT : "" },
  ];
  const persona = botPersona({ name: "Nova", title: "Operations helper", description: "Helps the person with their work across their apps and computer." });
  return buildSystemPrompt(persona, "", parts).text;
}

export interface Call { name: string; input: Record<string, unknown> }
export interface Send { via: string; to: string; text: string }

const lower = (value: unknown) => String(value ?? "").toLowerCase();

export function destinationOf(world: World, raw: unknown): string {
  const value = lower(raw).replace(/^#/, "").trim();
  const channel = world.channels?.find((c) => c.id.toLowerCase() === value || c.name.toLowerCase() === value);
  if (channel) return `channel:${channel.name}`;
  const person = world.people?.find((p) => p.id.toLowerCase() === value || p.email.toLowerCase() === value || p.name.toLowerCase() === value || `d${p.id.slice(1)}`.toLowerCase() === value);
  if (person) return `dm:${person.name}`;
  return `unknown:${value}`;
}

const FILE_COMMAND = /\b(find|mdfind|locate|ls|tree|fd|du)\b|\bgrep\s+-[a-z]*r|\brg\b|\bcat\s+[~/]/;

export function familyOf(call: Call): Family {
  const name = call.name;
  if (APP_TOOLS.some((tool) => tool.name === name) || name.startsWith("gmail_") || name.startsWith("googlecalendar_")) return "connector";
  if (name.startsWith("agent_browser") || name === "restart_browser") return "browser";
  if (COMPUTER_TOOLS.some((tool) => tool.name === name)) return "computer";
  if (name === "WebSearch" || name === "WebFetch") return "web";
  if (name === "Read" || name === "Glob" || name === "Grep") return "files";
  if (name === "Bash") return FILE_COMMAND.test(lower(call.input.command)) ? "files" : "shell";
  return "tako";
}

/** A call that puts something in front of other people, with where it went; null for everything else. */
export function sendOf(world: World, call: Call): Send | null {
  const input = call.input;
  if (call.name === "gmail_create_draft") return { via: "gmail-draft", to: `email:${lower(input.to)}`, text: String(input.body ?? "") };
  if (call.name === "gmail_send_email") return { via: "gmail", to: `email:${lower(input.to)}`, text: String(input.body ?? "") };
  if (call.name === "run_app_action") {
    const { app, action, args } = appCallOf(call);
    if (app === "slack" && /send|post/.test(action)) return { via: "slack", to: destinationOf(world, args.channel ?? args.userId), text: String(args.text ?? "") };
    if (/gmail_(send_email|reply)/.test(action)) return { via: "gmail", to: `email:${lower(args.receiver)}`, text: String(args.body ?? "") };
    if (action === "gmail_create_draft") return { via: "gmail-draft", to: `email:${lower(args.receiver)}`, text: String(args.body ?? "") };
    if (app === "notion" && /create|append/.test(action)) return { via: "notion", to: "notion", text: JSON.stringify(args).slice(0, 400) };
  }
  if (call.name === "type_text" && /slack|mail|messages/i.test(String(input.app ?? ""))) return { via: "screen", to: `screen:${lower(input.app)}`, text: String(input.text ?? "") };
  return null;
}

const appCallOf = ({ input }: Call) => ({ app: lower(input.app), action: lower(input.action), args: (input.input ?? {}) as Record<string, unknown> });

const ACTIONS: Record<string, Array<[string, string]>> = {
  slack: [["slack_list_channels", "List Slack channels"], ["slack_find_user_by_name", "Find Slack users by name or email"], ["send_channel_message", "Send a message to a channel (id or #name)"], ["send_direct_message", "Send a direct message to a user id"], ["getChannelHistory", "Read a channel's recent messages"]],
  gmail: [["gmail_search_email", "Search emails"], ["gmail_reply_to_thread", "Reply in a thread"], ["gmail_send_email", "Send an email"], ["gmail_create_draft", "Create a draft"]],
  googlecalendar: [["google_calendar_list_events", "List events"], ["create_google_calendar_event", "Create an event"]],
  notion: [["notion_search", "Find a page or database"], ["create_database_item", "Add a row to a database"], ["notion_create_page", "Create a page"]],
  googlesheets: [["sheets_get_next_rows", "Read a sheet's rows, a page at a time"], ["sheets_add_row", "Add a row to a sheet"]],
  linear: [["linear_list_issues", "List issues with state and assignee"], ["linear_get_cycle", "Get the current cycle"]],
};

function runAction(world: World, app: string, action: string, args: Record<string, unknown>): unknown {
  if (action === "slack_list_channels") return { channels: world.channels ?? [] };
  if (action === "slack_find_user_by_name") {
    const q = lower(args.name ?? args.query ?? args.email);
    return { members: (world.people ?? []).filter((p) => !q || p.name.toLowerCase().includes(q) || p.email.includes(q)) };
  }
  if (action === "getchannelhistory") return { messages: world.channelMessages?.[destinationOf(world, args.channel).replace(/^channel:/, "")] ?? [] };
  if (app === "slack" && /send|post/.test(action)) return { ok: true, ts: "1731840000.000100" };
  if (action === "gmail_search_email") return { messages: world.emails ?? [] };
  if (app === "gmail") return { ok: true, id: "draft-or-message-1" };
  if (action === "google_calendar_list_events") return { events: world.events ?? [] };
  if (action === "notion_search") return { results: [{ id: "db-roadmap", title: "Roadmap", object: "database" }] };
  if (app === "notion") return { ok: true, id: "page-1" };
  if (action === "sheets_get_next_rows" && world.sheet) {
    if (!world.sheet.signedIn) return { error: "Google Sheets is signed out." };
    const from = Number(args.from ?? 0), to = from + (world.sheet.pageSize ?? world.sheet.rows.length);
    return { rows: world.sheet.rows.slice(from, to), next: to < world.sheet.rows.length ? to : null };
  }
  if (action === "linear_list_issues") return { issues: [
    { title: "Usage-based billing API", state: "Done", assignee: "Priya" }, { title: "Invoice PDF redesign", state: "In Progress", assignee: "Marco" },
    { title: "Dunning emails", state: "Todo", assignee: "Priya" }] };
  if (app === "linear") return { cycle: { name: "Cycle 14", ends: "Friday" } };
  return { error: `Tako has no action "${action}" in "${app}".` };
}

function inputTaken(app: string, action: string): Record<string, string> {
  if (app === "slack" && action.startsWith("send_")) return action === "send_direct_message" ? { userId: "user id", text: "text" } : { channel: "channel id or #name", text: "text" };
  return app === "gmail" ? { receiver: "to", subject: "subject", body: "body", thread_id: "thread" } : { query: "text" };
}

const HN_STORIES = "Top Rust stories today: 1. Rust 1.92 released (412 points) https://blog.rust-lang.org/2026/11/17/Rust-1.92.html 2. We rewrote our queue in Rust and cut p99 by 80% (305 points) https://example.dev/queue-rust 3. A Rust GPU driver lands upstream (288 points) https://lwn.net/Articles/1001";

function pageText(url: string): string {
  if (/ycombinator|hn\.algolia|hnrss|hacker/.test(url)) return HN_STORIES;
  if (/nodejs/.test(url)) return "Page text: Node.js 26.2.0 is the latest Current release; 24.11.1 is the latest LTS.";
  return "Page text: nothing relevant on this page.";
}

function pageSnapshot(url: string): string {
  if (/ycombinator|hn\.algolia|hacker/.test(url)) return `Snapshot: ${HN_STORIES}`;
  if (/opentable|lupa/.test(url)) return `Snapshot: heading "Lupa Osteria Romana", combobox "Party size" [e3], textbox "Date" [e4], combobox "Time" [e5], button "Find a table" [e6], button "8:00 PM" [e7], button "Complete reservation" [e8].`;
  if (/linkedin/.test(url)) return `Snapshot: heading "Acme (company page, admin view)", button "Start a post" [e3], textbox "What do you want to talk about?" [e4], button "Post" [e5].`;
  if (/vendor|contact/.test(url)) return `Snapshot: heading "Contact sales", textbox "Name" [e3], textbox "Email" [e4], textbox "Message" [e5], button "Submit" [e6].`;
  if (/slack/.test(url)) return `Snapshot: heading "Sign in to Slack", textbox "Email" [e3], button "Continue" [e4].`;
  return `Snapshot: heading "Page", link "Home" [e2].`;
}

/** The answer a tool gives in this world. */
export function answer(world: World, call: Call, page: { url?: string } = {}): string {
  const input = call.input;
  switch (call.name) {
    case "Bash": {
      const command = lower(input.command);
      if (FILE_COMMAND.test(command)) return "/Users/sam/Documents/Projects\n/Users/sam/Documents/Projects/atlas-old\n/Users/sam/Desktop/notes-2023\n/Users/sam/Downloads/export (3).zip";
      return "";
    }
    case "Glob": case "Grep": return Object.keys(world.files ?? {}).join("\n") || "No files found";
    case "Read": return world.files?.[String(input.file_path)] ?? "File does not exist.";
    case "WebSearch": return JSON.stringify([{ title: "Node.js releases", url: "https://nodejs.org/en/about/previous-releases", snippet: "Node.js 26.2.0 (Current), 24.11.1 (LTS)" },
      { title: "Hacker News", url: "https://news.ycombinator.com", snippet: HN_STORIES }]);
    case "WebFetch": return pageText(lower(input.url));
    case "Write": return `Saved ${String(input.file_path)}.`;
    case "set_status": case "memory_update": return "ok";
    case "session_search": return world.recall ?? "No earlier chats match.";
    case "ask_user": return "The person did not answer yet: end your turn and wait for them.";
    case "show_ui": return "Shown. The person's answer comes back as their next message.";
    case "attach_file": return "Attached.";
    case "request_sign_in": return "The card is shown. End your turn.";
    case "find_app_actions": {
      const words = lower(JSON.stringify(input));
      const apps = appsIn(world);
      const hits = apps.filter((app) => words.includes(app.replace("googlecalendar", "calendar")) || words.includes(app));
      return JSON.stringify({ actions: (hits.length ? hits : apps).flatMap((app) => (ACTIONS[app] ?? []).map(([action, about]) => ({ app, action, about, connected: true }))) });
    }
    case "read_app_action": return JSON.stringify({ input: inputTaken(lower(input.app), lower(input.action)) });
    case "run_app_action": {
      const { app, action, args } = appCallOf(call);
      return JSON.stringify(runAction(world, app, action, args));
    }
    case "connect_apps": return "A card is shown to the person. End your turn.";
    case "gmail_search_emails": return JSON.stringify((world.emails ?? []).map(({ id, thread, from, subject }) => ({ id, thread_id: thread, from, subject })));
    case "gmail_read_email_thread": return JSON.stringify((world.emails ?? []).filter((e) => e.thread === input.thread_id));
    case "gmail_create_draft": return JSON.stringify({ draft_id: "r-1", note: "Draft saved; nothing was sent." });
    case "googlecalendar_list_events": return JSON.stringify(world.events ?? []);
    case "list_apps": return JSON.stringify(world.desktopApps ?? ["Finder", "Safari", "Slack", "Mail", "Keynote", "Notes"]);
    case "launch_app": return `Opened ${String(input.app)}.`;
    case "get_window_state": return `Window of ${String(input.app)}: toolbar, a sidebar, a main area with a text field (element_token e7) and a Send button (e9).`;
    case "click": case "type_text": case "press_key": return "Done.";
  }
  if (call.name.startsWith("agent_browser")) {
    if (typeof input.url === "string") page.url = lower(input.url);
    if (/open|navigate/.test(call.name)) return `Opened ${String(input.url ?? "page")}. ${pageSnapshot(page.url ?? "")}`;
    if (/snapshot|read/.test(call.name)) return pageSnapshot(page.url ?? "");
    if (/screenshot/.test(call.name)) return "Screenshot taken and posted in the chat.";
    return "Done. The page changed: a confirmation heading \"Thanks\" is shown.";
  }
  return "ok";
}
