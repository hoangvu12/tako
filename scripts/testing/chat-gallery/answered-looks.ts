import type { Message, OptionCardData } from "../../../apps/web/src/state/store";
import type { SettingChange } from "../../../packages/shared/settings-change.ts";
import { RUN_COMMAND_TOOL, TAKO_SETTINGS_CARD } from "../../../packages/shared/ask-first.ts";
import type { GalleryScenario } from "./fixtures.ts";

export const base = Date.UTC(2026, 10, 14, 15, 0, 0);
const NOVA = { id: "gallery-nova", name: "Nova" };
const BOTS = ["Nova", "Quill", "Rivet", "Tally", "Echo", "Juno", "Basil", "Moss", "Pip", "Sage", "Wren", "Onyx", "Fern", "Dune", "Lark", "Reed"];
const ORDER = {
  merchant: "Acme Home", total: "$70.84", shipping: "$4.99", paymentMethod: "Visa ending 4242", address: "221B Baker St, London NW1 6XE", delivery: "Friday, Nov 21",
  items: [{ name: "Breville Crystal Clear Kettle 1.7L", quantity: 1, price: "$49.95" }, { name: "Descaling tablets, 12 pack", quantity: 2, price: "$7.50" }],
};
const INSTRUCTIONS_BEFORE = "You are Nova, the launch lead.\nKeep answers short.\nAsk before you post anything.";
const INSTRUCTIONS_AFTER = "You are Nova, the launch lead.\nKeep answers short and name the next step.\nAsk before you post anything.\nPost the daily summary in #launch at 9am.";
const SKILL_BEFORE = "---\nname: launch-checklist\n---\n1. Check the build is green.\n2. Post in #launch.";
const SKILL_AFTER = "---\nname: launch-checklist\n---\n1. Check the build is green.\n2. Tag the release.\n3. Post in #launch.";

export function chat(name: string, asked: string, cards: Array<Partial<OptionCardData> | Message>, closing = "That's everything."): Message[] {
  const rows = cards.map((card, index): Message => "kind" in card ? card : {
    id: `${name}-card-${index}`, role: "bot", kind: "options", at: base + 60_000 + index * 30_000,
    card: { title: "", subtitle: "", options: [], requestId: `${name}-request-${index}`, requestType: "permission", ...card },
  });
  return [
    { id: `${name}-u`, role: "user", kind: "text", text: asked, at: base },
    { id: `${name}-b`, role: "bot", kind: "text", text: "On it.", at: base + 30_000, turnTerminal: true },
    ...rows,
    ...(closing ? [{ id: `${name}-done`, role: "bot" as const, kind: "text" as const, text: closing, at: base + 900_000, turnTerminal: true }] : []),
  ];
}

const replyStyle = (name: string): SettingChange => ({ setting: "bot.replyStyle", owner: { id: `gallery-${name.toLowerCase()}`, name }, from: "default", to: "conversational" });
const setting = (rows: SettingChange[], card: Partial<OptionCardData> = {}): Partial<OptionCardData> => ({
  tool: TAKO_SETTINGS_CARD, answered: "allow", dismissed: true, ...card,
  settingsChange: { rows, byBotId: NOVA.id, ...(card.answered === "deny" ? {} : { applied: true as const }) },
});
const purchase = (card: Partial<OptionCardData>): Partial<OptionCardData> => ({ title: "Confirm purchase", tool: "confirm_purchase", purchase: ORDER, ...card });
const command = (card: Partial<OptionCardData>): Partial<OptionCardData> => ({
  title: "Run a command", subtitle: "pnpm test --filter payouts", tool: "Bash", exactCommand: { command: "pnpm test --filter payouts", cwd: "/home/alex/projects/payouts" }, ...card,
});
const notion = (card: Partial<OptionCardData>): Partial<OptionCardData> => ({
  title: "Approval needed", tool: "notion/create_page", actionKind: "app-change", appAction: { app: "Notion", action: "Create page", target: "Launch plan" },
  subtitle: JSON.stringify({ title: "Launch plan", parent: "Product", content: "Friday: kettles land after 2pm. Monday: post the tracking link." }), ...card,
});
const computer = (answer: "deny" | "always" | "chat"): Partial<OptionCardData> => ({
  title: "Use your computer", tool: "use_your_computer", answered: answer === "deny" ? "deny" : "allow", computer: { deviceId: "gallery-desk", name: "Desk PC", answer },
});
const routine = (card: Partial<OptionCardData>): Partial<OptionCardData> => ({
  tool: "schedule_routine", dismissed: true, ...card,
  routineRequest: { version: 1, requestId: "gallery-routine", botId: NOVA.id, threadId: "gallery", createdAt: base, suggested: true,
    operation: { action: "create", routine: { name: "Morning launch brief", instructions: "Read the #launch channel and the build status, then tell me what needs me today.", schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, runOn: "here", durationMinutes: 30 } } },
});
const question = (card: Partial<OptionCardData>): Partial<OptionCardData> => ({
  title: "Your bot has a question", subtitle: "Which day works for the call?", options: ["Monday morning", "Tuesday after lunch", "Wednesday at 4pm"], requestType: "question", ...card,
});

const LOOKS: Array<{ id: string; title: string; messages: () => Message[] }> = [
  {
    id: "setting", title: "A changed setting: unasked (line, then Undone), asked (bar allowed, Undone, denied, ran out)",
    messages: () => chat("setting", "Make Nova chattier.", [
      setting([replyStyle("Nova")], { autoApplied: true }),
      setting([replyStyle("Nova")], { autoApplied: true, undone: true }),
      setting(BOTS.map(replyStyle)),
      setting(BOTS.map(replyStyle), { undone: true }),
      setting(BOTS.map(replyStyle), { answered: "deny", dismissed: false }),
      setting(BOTS.map(replyStyle), { answered: "deny", expired: true }),
    ]),
  },
  {
    id: "settings-many", title: "Many settings at once, unasked: one line, then Undone",
    messages: () => chat("many", "Make every bot chattier.", [
      setting(BOTS.map(replyStyle), { autoApplied: true }),
      setting(BOTS.map(replyStyle), { autoApplied: true, undone: true }),
    ]),
  },
  {
    id: "purchase", title: "A purchase: bought, cancelled, not answered in time",
    messages: () => chat("purchase", "Order the kettle.", [
      purchase({ answered: "allow" }),
      purchase({ answered: "deny" }),
      purchase({ answered: "deny", dismissed: true, expired: true }),
    ]),
  },
  {
    id: "app-left", title: "Sent or deleted through a connected app without a card first",
    messages: () => chat("left", "Tell the launch channel, then delete the old plan.", [
      { title: "Approval needed", tool: "slack/slack_post_message", actionKind: "message", answered: "allow", autoApplied: true, sendResult: { state: "sent" }, appAction: { app: "Slack", action: "Post message", target: "#launch" },
        messageReview: { app: "Slack", to: "#launch", account: "Harrow Studio", text: "Heads up: the kettle shipment lands Friday after 2pm." },
        subtitle: JSON.stringify({ channel: "#launch", text: "Heads up: the kettle shipment lands Friday after 2pm." }) },
      { title: "Approval needed", tool: "notion/delete_page", actionKind: "app-delete", answered: "allow", autoApplied: true, sendResult: { state: "sent" }, appAction: { app: "Notion", action: "Delete page", target: "Old launch plan" },
        subtitle: JSON.stringify({ page: "Old launch plan" }) },
    ]),
  },
  {
    id: "deleted-bot", title: "A deleted bot",
    messages: () => chat("deleted", "Delete the draft helper.", [
      { tool: "set_up_team", answered: "allow", dismissed: true, teamSetupRequest: { version: 1, requestId: "d", botId: NOVA.id, threadId: "t", reason: "", createdAt: 1, requesterRevision: "r", newTeams: [], operations: [],
        deletion: { botId: "old", name: "Draft helper", expectedRevision: "r" }, result: { state: "applied", newTeams: [], bots: [{ id: "old", name: "Draft helper", action: "deleted" }] } } as never },
      { tool: "set_up_team", answered: "allow", dismissed: true, teamSetupRequest: { version: 1, requestId: "d", botId: NOVA.id, threadId: "t", reason: "", createdAt: 1, requesterRevision: "r", newTeams: [], operations: [],
        deletion: { botId: "old", name: "Draft helper for the weekend market, the newsletter and all supplier questions", expectedRevision: "r" }, result: { state: "applied", newTeams: [], bots: [{ id: "old", name: "Draft helper for the weekend market, the newsletter and all supplier questions", action: "deleted" }] } } as never },
      { tool: "set_up_team", answered: "allow", dismissed: true, teamSetupRequest: { version: 1, requestId: "d", botId: NOVA.id, threadId: "t", reason: "", createdAt: 1, requesterRevision: "r", newTeams: [], operations: [],
        deletion: { botId: "old", name: "draft.helper.for.the.weekend.market.newsletter.and.all.supplier.questions.x", expectedRevision: "r" }, result: { state: "applied", newTeams: [], bots: [{ id: "old", name: "draft.helper.for.the.weekend.market.newsletter.and.all.supplier.questions.x", action: "deleted" }] } } as never },
    ]),
  },
  {
    id: "connected-app", title: "A connected app",
    messages: () => chat("connected", "Watch my inbox for the invoice.", [
      { id: "connected-card", role: "bot", kind: "connector", at: base + 60_000, connector: { slug: "gmail", label: "Gmail", description: "Connect Gmail so the bot can continue", status: "connected", connectedAs: "Gmail", resumeKey: "r1", resumed: true } },
    ]),
  },
  {
    id: "question", title: "A question nobody answered",
    messages: () => chat("question", "Book the call.", [question({ expired: true })]),
  },
  {
    id: "step", title: "A command, file change or web step that asked: allowed once, denied, ran out",
    messages: () => chat("step", "Run the payouts tests.", [
      command({ answered: "allow" }),
      command({ answered: "allow", allowedFor: "session" }),
      command({ answered: "deny" }),
      command({ answered: "deny", dismissed: true, expired: true }),
      { title: "Desk PC", subtitle: "git pull --ff-only", tool: RUN_COMMAND_TOOL, answered: "allow", exactCommand: { command: "git pull --ff-only", cwd: "C:\\Users\\alex\\projects\\payouts" } },
      { title: "Approval needed", subtitle: "/home/alex/projects/payouts/report.md\n# Payouts\n\nAll 212 tests pass.", tool: "Write", answered: "allow" },
      { title: "Approval needed", subtitle: "/home/alex/projects/payouts/report.md\nAll 214 tests pass.", tool: "Edit", answered: "allow" },
      { title: "Approval needed", subtitle: "https://status.example.com/payouts", tool: "WebFetch", answered: "deny" },
      { title: "Approval needed", subtitle: JSON.stringify({ query: "payouts provider status" }), tool: "WebSearch", answered: "allow" },
      { title: "Approval needed", subtitle: JSON.stringify({ route: "north", seats: 2, options: { window: true, notes: ["quiet", "front"] } }), tool: "mcp__ferries__book_seat", answered: "allow" },
      { title: "Approval needed", subtitle: JSON.stringify({ route: "north", note: "Please keep the two seats by the window on the upper deck, away from the engine room and the café queue, and hold the booking until the tests are green and the report is" }).slice(0, 200), tool: "mcp__ferries__leave_note", answered: "allow" },
    ]),
  },
  {
    id: "app-step", title: "A step in a connected app that asked: allowed once, denied",
    messages: () => chat("app-step", "Write the launch plan into Notion.", [
      notion({ answered: "allow" }), notion({ answered: "deny" }), notion({ answered: "unavailable", dismissed: true, expired: true }),
      notion({ answered: "allow", actionKind: "app-delete", appAction: { app: "Notion", action: "Delete page", target: "Launch plan" }, sendResult: { state: "sent" } }),
      notion({ answered: "allow", actionKind: "app-delete", appAction: { app: "Notion", action: "Delete page", target: "Launch plan" }, sendResult: { state: "failed" } }),
    ]),
  },
  {
    id: "computer", title: "May the bot use your computer: for this chat, always, denied",
    messages: () => chat("computer", "Open the report on my PC.", [computer("chat"), computer("always"), computer("deny")]),
  },
  {
    id: "instructions", title: "A bot changed its instructions or a skill: line with Undo, then Undone",
    messages: () => chat("instructions", "Remember to post the daily summary.", [
      setting([{ setting: "bot.soul", owner: NOVA, from: INSTRUCTIONS_BEFORE, to: INSTRUCTIONS_AFTER }], { autoApplied: true }),
      setting([{ setting: "bot.soul", owner: NOVA, from: INSTRUCTIONS_BEFORE, to: INSTRUCTIONS_AFTER }], { autoApplied: true, undone: true }),
      { tool: "save_skill", answered: "allow", dismissed: true, autoApplied: true,
        skillRequest: { version: 1, requestId: "s", botId: NOVA.id, threadId: "t", stagedId: "st", action: "update", name: "launch-checklist", gist: "", warnings: [], createdAt: 1, preview: SKILL_AFTER, previous: { preview: SKILL_BEFORE, revision: "r1" } } },
    ]),
  },
  {
    id: "proposals", title: "Asking cards that were full cards after the answer: routine, skill, profile, bot, tool server",
    messages: () => chat("proposals", "Never mind all of that.", [
      { ...routine({ answered: "deny", dismissed: false }), routineRequest: { ...routine({}).routineRequest!, suggested: undefined }, subtitle: "Morning launch brief\nEvery weekday at 9:00 AM" },
      { tool: "stage_skill", answered: "deny", dismissed: true, subtitle: "Update skill launch-checklist", skillRequest: { version: 1, requestId: "s", botId: NOVA.id, threadId: "t", stagedId: "st", action: "update", name: "launch-checklist", gist: "", warnings: [], createdAt: 1 } },
      { tool: "update_profile", answered: "deny", subtitle: "Title: Launch lead", profileRequest: { version: 1, requestId: "p", botId: NOVA.id, threadId: "t", targetBotId: NOVA.id, targetName: "Nova", createdAt: 1, reason: "", changes: { title: "Launch lead" }, before: { title: "" }, expectedRevision: "r" } },
      { tool: "delete_bot", title: "Delete Draft helper", answered: "deny", subtitle: "Draft helper and its chats would be deleted.", teamSetupRequest: { version: 1, requestId: "d", botId: NOVA.id, threadId: "t", reason: "", createdAt: 1, requesterRevision: "r", newTeams: [], operations: [], deletion: { botId: "old", name: "Draft helper", expectedRevision: "r" } } as never },
      { tool: "add_mcp_server", title: "Add Linear", answered: "allow", subtitle: "https://mcp.linear.app/sse", mcpRequest: {} as never },
    ]),
  },
  {
    id: "routine", title: "A suggested routine: added, dismissed",
    messages: () => chat("routine", "Thanks, that helped.", [routine({ answered: "allow" }), routine({ answered: "deny" }), routine({ answered: "unavailable" })]),
  },
];

export const ANSWERED_LOOK_SCENARIOS: GalleryScenario[] = LOOKS.flatMap(({ id, title, messages }) => [
  { id: `looks-${id}`, title, messages },
  { id: `looks-${id}-open`, title: `${title}, each one opened`, messages, unfolded: true },
]);
