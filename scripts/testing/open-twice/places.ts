import type { Press, Route } from "./measure.ts";

export interface Place extends Route {
  id: string;
  name: string;
  ownAddressesStartWith: readonly string[];
  asksEveryTimeBecause?: string;
}

export interface OutOfReach { id: string; name: string; why: string }

const PANEL = "main [data-chathead-pill]";
const tab = (id: string) => `#bot-panel [data-panel-tabs] [data-tab="${id}"]`;
const row = (page: string) => `#bot-panel [data-panel-page="${page}"]`;
const botRow = (name: string): Press => ({ on: "[data-sidebar-bot-row]", says: name });
const CLOSE_SETTINGS = "[data-settings-sheet] .settings-close";
const SEARCH = "[data-sidebar-search-toggle]";
const TYPED = "an answer to typed words is kept only while it shows";
const APPS = ["/api/connectors", "/api/mcp", "/api/email", "/api/app-tokens", "/api/logins"];
const APPS_WINDOW = "[data-sidebar-nav=apps]";
const COMPOSER = "[data-tour=composer] textarea";

const SETTINGS: readonly Press[] = ["[data-sidebar-account]", { on: "[role=menuitem]", says: "Settings" }];
const rail = (page: string) => `[data-settings-page="${page}"]`;
const settingsPage = (page: string) => ({ reach: SETTINGS, open: rail(page), leave: [rail("general")], area: `#settings-panel-${page}` });
const settingsSubPage = (page: string, open: string, block: string, on: readonly Press[] = []) =>
  ({ reach: [...SETTINGS, rail(page), ...on], open, leave: ["[data-settings-back]"], area: `#settings-panel-${page}:has([data-settings-block="${block}"])` });
const botPage = (page: string) => ({ reach: [PANEL, tab("advanced")], open: row(page), leave: [CLOSE_SETTINGS], area: `[data-bot-page="${page}"]` });
const BACK_TO_BOT = '[data-side-tab="bot"] [role=tab]';
const beside = (what: string) => `[data-side-column] ${what}`;
const botMenu = (name: string): Press => ({ on: "[data-sidebar-bot-row]", says: name, button: "right" });

export const PLACES: readonly Place[] = [
  { id: "bot-voice", name: "A bot's panel, Advanced tab: the voice chat section", ownAddressesStartWith: ["/api/voice/"],
    reach: [PANEL], open: tab("advanced"), leave: [tab("details")], area: '#bot-panel [data-panel-card="call"]' },
  { id: "bot-skills", name: "A bot's Skills page in Settings", ownAddressesStartWith: ["/api/bots/{bot}/skills"], ...botPage("skills") },
  { id: "far-bot-voice", name: "The voice chat section of a bot on another computer", ownAddressesStartWith: ["/api/voice/"],
    reach: [botRow("Remy"), PANEL], open: tab("advanced"), leave: [tab("details")], area: '#bot-panel [data-panel-card="call"]' },
  { id: "far-bot-skills", name: "The Skills page of a bot on another computer", ownAddressesStartWith: ["/api/bots/{far bot}/skills"],
    ...botPage("skills"), reach: [botRow("Remy"), PANEL, tab("advanced")] },
  { id: "bot-advanced", name: "A bot's panel, Advanced tab: the counts of its memories, its skills and the jobs it knows",
    ownAddressesStartWith: ["/api/bots/{bot}/library", "/api/bots/{bot}/skills", "/api/bots/{bot}/known-jobs"],
    reach: [PANEL], open: tab("advanced"), leave: [tab("details")], area: '#bot-panel [data-panel-tabpanel="advanced"]' },
  { id: "bot-details", name: "A bot's panel, Details tab: its routines, the last line of each chat and its messaging apps",
    ownAddressesStartWith: ["/api/bots/{bot}/", "/api/threads/", "/api/chat-apps", "/api/waits"],
    reach: [PANEL, tab("advanced")], open: tab("details"), leave: [tab("advanced")], area: '#bot-panel [data-panel-tabpanel="details"]' },
  { id: "bot-designs", name: "A bot's panel, Designs tab: the list of its designs", ownAddressesStartWith: ["/api/bots/{bot}/designs"],
    reach: [PANEL], open: tab("designs"), leave: [tab("details")], area: '#bot-panel [data-designs]' },
  { id: "bot-library", name: "A bot's panel, Library tab: what the person and the bot sent each other", ownAddressesStartWith: ["/api/bots/{bot}/sent"],
    reach: [PANEL], open: tab("library"), leave: [tab("details")], area: '#bot-panel [data-panel-library]' },
  { id: "design", name: "One design, opened beside the chat", ownAddressesStartWith: ["/api/bots/{bot}/designs"],
    reach: [PANEL, tab("designs")], open: "#bot-panel [data-design] button", leave: [BACK_TO_BOT], area: beside("[data-design-canvas]") },
  { id: "bot-skill", name: "One skill of a bot: its instructions and files", ownAddressesStartWith: ["/api/bots/{bot}/skills/"],
    asksEveryTimeBecause: "a person approves a skill by its text, so an old text is never shown",
    reach: [PANEL, tab("advanced"), row("skills")], open: { on: '[data-bot-page="skills"] button', says: "trip-notes" }, leave: ["[data-settings-back]"], area: '[data-settings-sheet]:has([data-settings-back]):not(:has([aria-label="Use weekly-review"]))' },
  { id: "bot-jobs", name: "The jobs a bot knows", ownAddressesStartWith: ["/api/bots/{bot}/known-jobs"], ...botPage("jobs") },
  { id: "bot-job", name: "One job a bot knows: its steps", ownAddressesStartWith: ["/api/bots/{bot}/known-jobs"],
    reach: [PANEL, tab("advanced"), row("jobs")], open: '[data-panel-row="job:book-a-cabin"]', leave: ["[data-settings-back]"], area: '[data-bot-page="jobs"]:has([data-panel-row="delete-job"])' },
  { id: "bot-instructions", name: "A bot's Instructions page", ownAddressesStartWith: ["/api/bots/{bot}/soul"], ...botPage("instructions") },
  { id: "bot-memory", name: "A bot's Memory page", ownAddressesStartWith: ["/api/bots/{bot}/library"], ...botPage("memory") },
  { id: "bot-tools", name: "A bot's Tools page: its apps and mailbox", ownAddressesStartWith: ["/api/email", "/api/connectors", "/api/mcp", "/api/bots/{bot}/"], ...botPage("tools") },
  { id: "bot-permissions", name: "A bot's Permissions page", ownAddressesStartWith: ["/api/bots/{bot}/"], ...botPage("permissions") },
  { id: "bot-document", name: "A document of a bot, opened beside the chat", ownAddressesStartWith: ["/api/bots/{bot}/documents/"],
    reach: [], open: "[data-document-card]", leave: ["[data-side-hide]"], area: "[data-side-column]" },
  { id: "routine", name: "One routine: its settings and what it costs", ownAddressesStartWith: ["/api/routines"],
    reach: [PANEL], open: "#bot-panel [data-panel-routine] button", leave: [BACK_TO_BOT], area: beside("[data-routine-page]") },
  { id: "follow-up", name: "One follow-up: what a bot waits for and does then", ownAddressesStartWith: ["/api/waits"],
    reach: [PANEL], open: "#bot-panel [data-panel-follow-up] button", leave: [BACK_TO_BOT], area: beside("[data-follow-up-page]") },
  { id: "things-to-open", name: "What can be opened beside the chat, with the number of tasks to look at", ownAddressesStartWith: ["/api/tracked-tasks", "/api/devices"],
    reach: [PANEL], open: "[data-side-plus]", leave: [BACK_TO_BOT], area: "[data-side-new]" },
  { id: "tasks", name: "The list of the bots' tasks", ownAddressesStartWith: ["/api/tracked-tasks"],
    reach: [PANEL, "[data-side-plus]"], open: "[data-side-offer=tasks]", leave: [BACK_TO_BOT, "[data-side-plus]"], area: beside("[data-tasks]") },
  { id: "check-in", name: "The main bot's check-in page", ownAddressesStartWith: ["/api/check-in"],
    reach: [botRow("Olive"), PANEL], open: '#bot-panel [data-panel-row="check-in"] button', leave: [BACK_TO_BOT], area: beside("[data-check-in-page]") },
  { id: "keeping-track", name: "What the main bot keeps track of", ownAddressesStartWith: ["/api/to-do"],
    reach: [botRow("Olive"), PANEL, '#bot-panel [data-panel-row="check-in"] button'], open: beside('[data-panel-row="keeping-track"]'), leave: ['[data-side-tab="checkIn"] [role=tab]'], area: beside("[data-keeping-track]") },
  { id: "chats-between-bots", name: "The conversation between two bots", ownAddressesStartWith: ["/api/threads/"],
    reach: [PANEL], open: "#bot-panel [data-bot-dm] button", leave: [BACK_TO_BOT], area: beside('[data-bot-dm=""]') },
  { id: "another-chat", name: "Another bot's chat", ownAddressesStartWith: ["/api/threads/"],
    reach: [], open: botRow("Sage"), leave: [botRow("Pepper")], area: 'main:has([aria-label="Message Sage"])' },
  { id: "old-quote", name: "A chat with a reply to a message from long ago", ownAddressesStartWith: ["/api/threads/"],
    reach: [], open: botRow("Basil"), leave: [botRow("Pepper")], area: 'main:has([aria-label="Message Basil"])' },
  { id: "app-card", name: "A chat in which a bot asks to connect an app", ownAddressesStartWith: ["/api/threads/", "/api/connectors", "/api/bots/{id}/"],
    reach: [], open: botRow("Clove"), leave: [botRow("Pepper")], area: 'main:has([aria-label="Message Clove"])' },
  { id: "tool-result", name: "The whole result of a tool in a chat", ownAddressesStartWith: ["/api/threads/{chat}/messages/"],
    reach: [".adv-turn-head"], open: '[data-testid="tool-activity"] .adv-row[aria-expanded="false"]', leave: [botRow("Sage"), botRow("Pepper"), '.adv-turn-head[aria-expanded="false"]'], area: '[data-testid="tool-activity"]:has([aria-expanded="true"])', alsoPushes: "main" },
  { id: "call-words", name: "What was said on a call, in the chat", ownAddressesStartWith: ["/api/voice/call/"],
    reach: [], open: '[data-testid="call-record"]', leave: [botRow("Sage"), botRow("Pepper")], area: '[data-testid="call-record"]:not([data-call-line])', alsoPushes: "main" },
  { id: "command-output", name: "What a running command of a bot printed", ownAddressesStartWith: ["/api/threads/"],
    asksEveryTimeBecause: "a running command goes on printing",
    reach: [botRow("Juno"), "[data-started-pill] button"], open: '[data-started-command] button[aria-expanded="false"]', leave: ['[data-started-command] button[aria-expanded="true"]'], area: "[data-command-output]", alsoPushes: "[data-started-work]" },
  { id: "composer-files", name: "The message box: files offered after @", ownAddressesStartWith: ["/api/threads/{chat}/reference-files"],
    reach: [COMPOSER], open: { types: "@" }, leave: [{ key: "Backspace" }], area: '[data-suggestions=mentions]' },
  { id: "composer-skills", name: "The message box: skills offered after /", ownAddressesStartWith: ["/api/bots/{bot}/skills"],
    reach: [COMPOSER], open: { types: "/" }, leave: [{ key: "Backspace" }], area: "[role=listbox]" },
  { id: "search", name: "Search: what the bots and the chats say", ownAddressesStartWith: ["/api/search"], asksEveryTimeBecause: TYPED,
    reach: [SEARCH], open: { types: "ferry" }, leave: [{ key: "Escape" }, SEARCH], area: '[data-command-palette]:has(input[value="ferry"])' },
  { id: "find-in-chat", name: "Find in this conversation", ownAddressesStartWith: ["/api/search"], asksEveryTimeBecause: TYPED,
    reach: [COMPOSER, { key: "Ctrl+F" }], open: { types: "pack" }, leave: [{ key: "Escape" }, { key: "Ctrl+F" }], area: 'main div:has(> input[aria-label="Find in this conversation"][value="pack"])' },
  { id: "apps-tool-servers", name: "The Apps window: your own tool servers", ownAddressesStartWith: APPS,
    reach: [APPS_WINDOW], open: "[data-own-servers]", leave: ["[data-connect-apps] [data-settings-back]"], area: "[data-own-servers-page]" },
  { id: "bot-templates", name: "The shared library: the Bot templates window", ownAddressesStartWith: ["/api/team-library", "/api/teams"],
    reach: [APPS_WINDOW], open: "[data-bot-templates-link]", leave: [".templates-sheet .settings-close", APPS_WINDOW], area: ".templates-sheet" },
  { id: "bot-menu", name: "The menu of a bot in the sidebar, with the computers it can move to", ownAddressesStartWith: ["/api/devices"],
    reach: [], open: botMenu("Pepper"), leave: [{ key: "Escape" }], area: "[role=menu]" },
  { id: "new-bot", name: "The New bot window: which computer it runs on", ownAddressesStartWith: ["/api/devices", "/api/home", "/api/bot-defaults"],
    reach: [], open: '[aria-label="New bot"]', leave: [{ on: "[data-create-bot-dialog] button", says: "Cancel" }], area: "[data-create-bot-dialog]" },
  { id: "new-chat-on-computer", name: "The window for a new conversation on a chosen computer", ownAddressesStartWith: ["/api/bots/{bot}/devices"],
    reach: [botMenu("Pepper")], open: { on: "[role=menuitem]", says: "New conversation on a device" }, leave: [{ key: "Escape" }, botMenu("Pepper")], area: '[data-panel-modal="device-thread"]' },
  { id: "settings-voice", name: "Settings, Voice", ownAddressesStartWith: ["/api/voice/"], ...settingsPage("voice") },
  { id: "settings-permissions", name: "Settings, Permissions: which computers bots may use", ownAddressesStartWith: ["/api/computer-use/", "/api/devices"], ...settingsPage("permissions") },
  { id: "settings-computer", name: "Settings, Computer: your computers, the shared home, added servers and their desktops",
    ownAddressesStartWith: ["/api/devices", "/api/home", "/api/computers", "/api/instant-events"], ...settingsPage("computer") },
  { id: "settings-one-computer", name: "Settings, Computer: one other computer", ownAddressesStartWith: ["/api/devices", "/api/browser"],
    reach: [...SETTINGS, rail("computer")], open: { on: "[data-device-row]", says: "laptop" }, leave: ["[data-settings-back]"], area: '#settings-panel-computer:has([data-panel-row="device-name"])' },
  { id: "settings-sign-ins", name: "Settings, Computer: browsers signed in from elsewhere", ownAddressesStartWith: ["/api/auth/"],
    ...settingsSubPage("computer", '[data-panel-page="elsewhere"]', "remote", ["#settings-panel-computer [data-settings-fold]"]) },
  { id: "settings-phone", name: "Settings, Phone: paired phones, beside a code that is made new each time", ownAddressesStartWith: ["/api/mobile/devices"], ...settingsPage("texting") },
  { id: "settings-vault", name: "Settings, Vault: logins, saved secrets and contacts", ownAddressesStartWith: ["/api/logins", "/api/saved-secrets", "/api/vault/"], ...settingsPage("vault") },
  { id: "settings-models", name: "Settings, Models: AI connections, hidden ones and a new bot's model",
    ownAddressesStartWith: ["/api/bot-defaults", "/api/instances", "/api/cli-candidates", "/api/model-providers"], ...settingsPage("models") },
  { id: "settings-model-companies", name: "Settings, Models: the list of model companies", ownAddressesStartWith: ["/api/model-providers", "/api/models"], ...settingsSubPage("models", '[data-panel-page="companies"]', "companies") },
  { id: "settings-model-server", name: "Settings, Models: your own model server", ownAddressesStartWith: ["/api/model-providers", "/api/models"], ...settingsSubPage("models", '[data-panel-page="own-server"]', "ownServer") },
  { id: "settings-keys", name: "Settings, Models: keys", ownAddressesStartWith: ["/api/keys", "/api/config"], ...settingsSubPage("models", '[data-panel-page="keys"]', "connections") },
  { id: "settings-tool-servers", name: "Settings, Advanced, Apps: tool servers", ownAddressesStartWith: ["/api/mcp/"],
    ...settingsSubPage("advanced", '[data-panel-page="mcp"]', "mcp", ['[data-settings-advanced="apps"]']) },
  { id: "apps", name: "The Apps window: the apps connected and the ones to connect", ownAddressesStartWith: ["/api/connectors/", "/api/app-tokens", "/api/email", "/api/mcp/", "/api/logins"],
    reach: [], open: '[data-sidebar-nav="apps"]', leave: ["[data-connect-apps] .settings-close"], area: "[data-connect-apps] .settings-panel" },
  { id: "one-app", name: "One app's page in the Apps window: its accounts and what bots can do with it", ownAddressesStartWith: ["/api/connectors/", "/api/app-tokens", "/api/email"],
    reach: ['[data-sidebar-nav="apps"]'], open: '[data-app-row="slack"] > button', leave: ["[data-connect-apps] [data-settings-back]"], area: "[data-app-page]" },
  { id: "settings-backups", name: "Settings, Advanced: backups", ownAddressesStartWith: ["/api/workspace-backup/"], ...settingsSubPage("advanced", '[data-settings-advanced="backups"]', "backups") },
  { id: "settings-storage", name: "Settings, Storage: bots' files and attachments", ownAddressesStartWith: ["/api/storage/", "/api/attachment-storage"], ...settingsPage("storage"),
    leaveOnceThereIs: '[aria-busy="false"] > p > [data-storage-total]' },
  { id: "settings-usage", name: "Settings, Usage: the battery report and the daily graph", ownAddressesStartWith: ["/api/usage"], ...settingsPage("usage") },
  { id: "settings-usage-breakdown", name: "Settings, Usage: totals, costs by bot and model, and the list of runs", ownAddressesStartWith: ["/api/usage?", "/api/usage/traces"],
    reach: [...SETTINGS, rail("usage")], open: '[data-panel-page="breakdown"]', leave: ["[data-settings-back]"], area: '#settings-panel-usage:has([data-testid="usage-totals"])' },
  { id: "settings-usage-run", name: "Settings, Usage: one run in detail", ownAddressesStartWith: ["/api/usage/traces/"],
    reach: [...SETTINGS, rail("usage"), '[data-panel-page="breakdown"]'], open: { on: '#settings-panel-usage section[aria-label="Runs"] li button', says: "What will the weather be?" }, leave: [{ on: "#settings-panel-usage button", says: "All runs" }], area: '#settings-panel-usage:not(:has([data-testid="usage-totals"]))' },
  { id: "settings-updates", name: "Settings, Updates", ownAddressesStartWith: ["/api/updates/"], ...settingsPage("updates") },
];

export const OUT_OF_REACH: readonly OutOfReach[] = [
  { id: "inbox-question", name: "A question in the inbox: what the bot said before it", why: "the inbox opens only from the notice after an answer could not be sent" },
  { id: "call-voice-choices", name: "The voice choices during a call", why: "needs a running call with a microphone" },
  { id: "first-setup-voice", name: "First setup: the voice step", why: "a person sees it once, before setup is finished, so there is no second opening" },
  { id: "settings-import", name: "Settings, General: bringing in another app's setup", why: "it only looks for a setup inside the desktop app" },
  { id: "phone-vault", name: "The phone app's vault", why: "needs the phone app" },
  { id: "phone-check-in", name: "The phone app's check-in, with What to tell me about and What I'm keeping track of", why: "needs the phone app" },
  { id: "phone-updates", name: "The phone app's updates page", why: "needs the phone app" },
  { id: "sidebar-last-line", name: "The last line of a bot's main chat in the sidebar while an empty chat of it is open", why: "a new chat opens with a greeting, so the bot's row already has a last line" },
  { id: "phone-search", name: "The phone app's search", why: "needs the phone app" },
  { id: "phone-routines", name: "The phone app's routines", why: "needs the phone app" },
  { id: "first-setup-ai", name: "First setup: the AI apps and their sign-in", why: "a person sees it once, before setup is finished, so there is no second opening" },
  { id: "link-preview", name: "The preview of a link in a chat", why: "needs a public page on the internet" },
  { id: "pull-request", name: "The card of a pull request in a chat", why: "needs GitHub" },
  { id: "app-event", name: "One routine: the choices of an app's event", why: "needs a connected app" },
  { id: "app-page", name: "An app's own page in a chat", why: "needs a connected app" },
  { id: "limit-notices", name: "The notices about a subscription's limit and its reset", why: "needs a signed-in subscription" },
  { id: "server-behind", name: "The notice that the server is older than the app", why: "it is asked once when the app starts, so there is no second opening" },
  { id: "live-computer", name: "The live view of a bot's computer", why: "needs a running desktop for the bot" },
  { id: "restore-progress", name: "The progress screen while a backup is restored", why: "it replaces the app until the restart, so there is no second opening" },
  { id: "update-notice", name: "The notice after an update was rolled back", why: "it is asked once when the app starts, so there is no second opening" },
];
