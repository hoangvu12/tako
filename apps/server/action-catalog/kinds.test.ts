import { describe, expect, it } from "vite-plus/test";

import { ACTION_KINDS, KINDS_A_READ_ONLY_BOT_MAY_DO, type ActionKind } from "../../../packages/shared/action-kinds.ts";
import type { AppCall } from "../../../packages/shared/app-calls.ts";
import type { AppActionListing } from "../../../packages/shared/connected-apps.ts";
import { APP_TOOL_KINDS, appActionKind, BOT_TOOL_KINDS, BROWSER_TOOL_KINDS, CARD_KINDS, cardKind, COMPUTER_COMMAND_KINDS, COMPUTER_TOOL_KINDS, EMAIL_TOOL_KINDS, EVENT_KINDS, KINDS_BY_CALL, MESSAGE_KINDS, toolKind } from "../../../packages/shared/kinds-of.ts";
import type { OptionCardData } from "../../../packages/shared/wire.ts";
import { builtInCatalog } from "../app-actions/catalog.ts";
import { APP_TOOLS } from "../app-door/tools.ts";
import { createComputerTools } from "../computers/computer-tools.ts";
import { DESKTOP_COMMANDS, DESKTOP_TOOL_DEFINITIONS } from "../computers/device-control/desktop-tools.ts";
import { CONTROL_TOOL } from "../control/control-tool.ts";
import { availableTools } from "../drivers/agents-catalog.ts";
import { ACTION_CATALOG } from "./index.ts";

const HOW_TO_ANSWER = `
noKind: a bot can do this and nothing says whether it asks or what stays in the chat. Give it a kind of
  packages/shared/action-kinds.ts in packages/shared/kinds-of.ts.
kindForNothing: it is gone, so take it out of packages/shared/kinds-of.ts.`;

const rollCall = (there: readonly string[], kinds: Readonly<Record<string, unknown>>) => ({
  noKind: there.filter((name) => !Object.hasOwn(kinds, name)),
  kindForNothing: Object.keys(kinds).filter((name) => !there.includes(name)),
});
const NOTHING_WRONG = { noKind: [], kindForNothing: [] };

const EVERYTHING = { skillAuthoring: true, voiceNotes: true, xResearch: true, research: true, chief: true, tako: true, scripts: true, pageReader: true, botId: "" };
const botToolDefinitions = [EVERYTHING, { ...EVERYTHING, checkIn: "helper" as const }, { ...EVERYTHING, checkIn: "main-bot" as const }].flatMap((profile) => availableTools(profile));
const botTools = [...new Set(botToolDefinitions.map(({ name }) => name))];
const namesOf = (listed: unknown) => (listed as { tools: { name: string }[] }).tools.map(({ name }) => name);

const appCall = (app: string, { name, label, effect, raw }: AppActionListing, input?: unknown): AppCall =>
  ({ slug: `${app}/${name}`, arguments: input, app: { id: app, action: name, label, effect, ...(raw ? { raw } : {}), account: "a", connectedAt: 0, version: "1" } });
const appCalls = Object.entries(builtInCatalog().actions).flatMap(([app, actions]) => actions.map((action) => appCall(app, action)));

const card = (more: Partial<OptionCardData>): OptionCardData => ({ title: "", subtitle: "", options: [], requestType: "permission", ...more });
const routineCard = ({ action = "create", ...more }: { action?: string; suggested?: true }) =>
  card({ tool: "manage_routine", routineRequest: { operation: { action }, ...more } as unknown as OptionCardData["routineRequest"] });

describe("the one table of kinds", () => {
  it("has a kind for every bot tool", () => {
    expect(rollCall(botTools, BOT_TOOL_KINDS), HOW_TO_ANSWER).toEqual(NOTHING_WRONG);
  });

  it("has a kind for every app tool", () => {
    expect(rollCall(APP_TOOLS.map(({ name }) => name), APP_TOOL_KINDS), HOW_TO_ANSWER).toEqual(NOTHING_WRONG);
  });

  it("has a kind for every computer command", () => {
    expect(rollCall(Object.values(DESKTOP_COMMANDS).flat(), COMPUTER_COMMAND_KINDS), HOW_TO_ANSWER).toEqual(NOTHING_WRONG);
  });

  it("has a kind for every tool of the computer server", () => {
    const { list } = createComputerTools({ desktopTools: DESKTOP_TOOL_DEFINITIONS } as unknown as Parameters<typeof createComputerTools>[0]);
    expect(rollCall([...namesOf(list()), CONTROL_TOOL], COMPUTER_TOOL_KINDS), HOW_TO_ANSWER).toEqual(NOTHING_WRONG);
  });

  it("has a kind for every action of a bot tool that does several things", () => {
    const actionsOf = (tool: string) => {
      const { properties } = botToolDefinitions.find(({ name }) => name === tool)!.inputSchema as { properties: { action?: { enum?: string[] } } };
      return properties.action?.enum;
    };
    for (const [tool, { kinds }] of Object.entries(KINDS_BY_CALL)) {
      const actions = botTools.includes(tool) ? actionsOf(tool) : undefined;
      if (actions) expect(rollCall(actions, kinds), `${tool}: ${HOW_TO_ANSWER}`).toEqual(NOTHING_WRONG);
    }
  });

  it("has no row that nothing uses", () => {
    const cards = Object.values(CARD_KINDS).filter((kind) => typeof kind === "string");
    const used = new Set<string>([
      ...ACTION_CATALOG.map(({ kind }) => kind), ...appCalls.map(appActionKind), ...cards, cardKind(routineCard({ suggested: true })),
      ...[BOT_TOOL_KINDS, APP_TOOL_KINDS, BROWSER_TOOL_KINDS, COMPUTER_COMMAND_KINDS, COMPUTER_TOOL_KINDS, EMAIL_TOOL_KINDS, MESSAGE_KINDS, EVENT_KINDS].flatMap((kinds) => Object.values(kinds)),
      ...["Bash", "Edit", "mcp__linear__create_issue"].map((name) => toolKind(name)),
    ]);
    expect(Object.keys(ACTION_KINDS).filter((kind) => !used.has(kind))).toEqual([]);
  });
});

describe("the kind of a tool", () => {
  it("is Tako's own only under a server name nobody else can take; a name nobody knows is checked", () => {
    expect(toolKind("mcp__agents__send_message")).toBe("words");
    for (const name of ["mcp__linear__send_message", "mcp__email__EMAIL_READ_MESSAGE", "send_message", "mcp__browser__agent_browser_new_thing", "constructor", "mcp__agents__toString"]) {
      expect(toolKind(name), name).toBe("added-tool");
    }
    expect(ACTION_KINDS["added-tool"].asks).toBe("checked");
  });

  it("follows what the call does, when the tool does several things", () => {
    const kind = (tool: string, args: Record<string, unknown>) => toolKind(`mcp__agents__${tool}`, args);
    expect(kind("memory_update", { action: "forget" })).toBe("delete-data");
    expect(kind("memory_update", { action: "write" })).toBe("own-memory");
    for (const tool of ["mcp_server", "manage_bot_skills", "background_job"]) expect(kind(tool, { action: "list" }), tool).toBe("look");
    expect(kind("chat_app_bots", { action: "status" })).toBe("look");
    expect([kind("select_computer", {}), kind("select_computer", { computer: "desk" })]).toEqual(["look", "use-computer"]);
    expect([kind("app_settings", {}), kind("app_settings", { action: "set" })]).toEqual(["look", "small-change"]);
    expect(kind("mcp_server", { action: "something new" })).toBe("added-tool");
    expect(toolKind("mcp__computer__desktop_act", { command: "click" })).toBe("computer-commit");
  });

  it("is something a Read-only bot may do in a browser or on a computer only when it looks", () => {
    const allowed = (kinds: Readonly<Record<string, string>>) => Object.keys(kinds).filter((name) => KINDS_A_READ_ONLY_BOT_MAY_DO.has(kinds[name] as ActionKind)).toSorted();
    expect(allowed(COMPUTER_COMMAND_KINDS)).toEqual([...DESKTOP_COMMANDS.desktop_observe].toSorted());
    expect(allowed(BROWSER_TOOL_KINDS)).toEqual([
      "back", "forward", "get_text", "get_title", "get_url", "open", "read", "reload", "screenshot", "scroll", "skills_get", "snapshot", "tab_list", "tab_new", "tab_switch", "tools_profiles", "wait_for_load", "wait_for_selector", "wait_for_text", "wait_ms",
    ].map((name) => `agent_browser_${name}`).concat("restart_browser"));
  });

  it("costs money for a paid research call, and is a look for a search", () => {
    expect([toolKind("mcp__agents__research_call"), toolKind("mcp__agents__web_search_many")]).toEqual(["spending", "look"]);
  });

  it("is a command when an engine titles the call with its command line", () => {
    expect(toolKind("git push origin main")).toBe("command");
  });
});

describe("the kind of an app action", () => {
  it("is one its effect allows, for every app action there is", () => {
    const allowed: Record<string, readonly string[]> = {
      read: ["look"], write: ["app-change", "app-send", "message", "buy"], delete: ["app-delete", "buy"], raw: ["app-change", "message"],
    };
    const wrong = appCalls.filter((call) => !allowed[call.app.raw ? "raw" : call.app.effect]?.includes(appActionKind(call)));
    expect(wrong.map((call) => `${call.slug} (${call.app.effect}): ${appActionKind(call)}`), "give its effect a kind in packages/shared/kinds-of.ts").toEqual([]);
  });

  it("tells a reviewed message, a send, a purchase, a deletion and a plain change apart", () => {
    const kind = (app: string, name: string, effect: AppActionListing["effect"], input?: unknown) => appActionKind(appCall(app, { name, label: name, about: "", effect }, input));
    expect(kind("gmail", "send_email", "write", { receiver: ["dana@example.com"], subject: "Hi", body: "Hello" })).toBe("message");
    expect(kind("notes", "share_page", "write")).toBe("app-send");
    expect(kind("shop", "create_order", "write")).toBe("buy");
    expect(kind("notes", "delete_page", "delete")).toBe("app-delete");
    expect(kind("notes", "update_page", "write")).toBe("app-change");
  });
});

describe("the kind of an asking card", () => {
  it("tells a suggested routine from one changed and one deleted", () => {
    expect(cardKind(routineCard({ suggested: true }))).toBe("suggested-routine");
    for (const action of ["create", "update", "pause", "resume", "run_now"]) expect(cardKind(routineCard({ action })), action).toBe("own-work");
    expect(cardKind(routineCard({ action: "delete" }))).toBe("delete-data");
    expect(cardKind(card({ webhookRequest: { operation: { action: "delete", webhookId: "w" } } as OptionCardData["webhookRequest"] }))).toBe("delete-data");
  });

  it("is what the card says, else what it holds, else its tool's", () => {
    expect(cardKind(card({ tool: "tako_action_card", actionKind: "delete-bot" }))).toBe("delete-bot");
    expect(cardKind(card({ tool: "GMAIL_X", outboundRequest: { tool: "GMAIL_X", app: "Gmail" } }))).toBe("app-send");
    expect(cardKind(card({ tool: "confirm_purchase", outboundRequest: { tool: "confirm_purchase", app: null, purchase: true } }))).toBe("buy");
    expect(cardKind(card({ tool: "Bash" }))).toBe("command");
    expect(cardKind(card({ requestType: "question", tool: "x_search" }))).toBe("your-words");
  });
});
