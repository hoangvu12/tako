export const ADVANCED_PAGES = [
  { id: "apps", labelKey: "settings.w6.apps.title", icon: "plug", sections: ["apps", "builder", "experimental"] },
  { id: "backups", labelKey: "settings.section.backups", icon: "database", sections: ["backups"] },
] as const;

export const SETTINGS_PANES = [
  { id: "general", labelKey: "settings.section.general", icon: "settings-gear", sections: ["general", "appearance", "looks", "import"] },
  { id: "voice", labelKey: "settings.voice.title", icon: "mic", sections: ["voice"] },
  { id: "texting", labelKey: "settings.grok.group.phone", icon: "device-mobile", sections: ["texting", "companion"] },
  { id: "computer", labelKey: "settings.simple.page.computer", icon: "display", sections: ["computer", "desktopWorkspaces", "remote"] },
  { id: "vault", labelKey: "settings.w6.pane.vault", icon: "vault", sections: ["logins"] },
  { id: "models", labelKey: "settings.pane.models", icon: "sparkle", sections: ["engines", "companies", "ownServer", "connections"] },
  { id: "skills", labelKey: "settings.section.skills", icon: "book", sections: ["skills"] },
  { id: "bots", labelKey: "settings.pane.bots", icon: "robot", sections: ["bots"], rail: false },
  { id: "usage", labelKey: "settings.pane.usage", icon: "chart-bars", sections: ["usage"] },
  { id: "storage", labelKey: "settings.pane.storage", icon: "hard-drive", sections: ["storage"] },
  { id: "updates", labelKey: "settings.simple.page.updates", icon: "cloud-download", sections: ["updates", "about"] },
  { id: "advanced", labelKey: "settings.pane.advanced", icon: "sliders", sections: ["advanced", "apps", "builder", "experimental", "backups"] },
] as const;

export const PAGE_OPENED_BY_SECTION = {
  import: { id: "import", title: "settings.import.rowTitle" },
  remote: { id: "elsewhere", title: "settings.simple.computer.browser", fold: "settings.docs.advanced" },
  desktopWorkspaces: { id: "elsewhere", title: "settings.simple.computer.browser", fold: "settings.docs.advanced" },
  connections: { id: "keys", title: "settings.section.connections" },
  companies: { id: "companies", title: "models.directory.title" },
  ownServer: { id: "own-server", title: "settings.simple.ai.custom" },
} as const;

export const BOT_SETTINGS_LABELS = {
  instructions: "botPanel.ui.botSettingsSimpleInstructions",
  memory: "botPanel.memoryRow",
  skills: "botPanel.ui.botSettingsSimpleSkills",
  identity: "botPanel.ui.botSettingsSectionsIdentity",
  tools: "botPanel.page.tools",
  permissions: "botPanel.ui.botSettingsSectionsPermissions",
  chatApps: "chatApps.title",
  folder: "botPanel.page.folder",
  backups: "botPanel.page.backups",
  computer: "botPanel.useComputer",
} as const;

export type BotSettingsRow = keyof typeof BOT_SETTINGS_LABELS;
export type BotSettingsPage = Exclude<BotSettingsRow, "computer">;
export type SettingsSection = (typeof SETTINGS_PANES)[number]["sections"][number];

const spot = <const Steps extends readonly [string, ...string[]]>(section: SettingsSection, ...steps: Steps) => ({ section, steps });

export const SETTINGS_SPOTS = {
  theme: spot("appearance", "settings.theme.title"),
  "message-color": spot("appearance", "settings.accent.title"),
  language: spot("appearance", "settings.language.title"),
  "bot-order": spot("appearance", "settings.botOrder.title"),
  "needs-you-on-top": spot("appearance", "settings.needsYouTop.title"),
  "talking-style": spot("appearance", "settings.talkingStyle.title"),
  "quick-updates": spot("appearance", "settings.quickUpdates.title"),
  "compact-idle-chats": spot("appearance", "settings.compactIdleChats.title"),
  "talk-shortcut": spot("appearance", "settings.talk.title"),
  "point-and-ask": spot("appearance", "settings.point.title"),
  "send-key": spot("appearance", "settings.sendKey.title"),
  "sending-while-busy": spot("appearance", "settings.followUp.title"),
  notifications: spot("appearance", "settings.deviceNotifications.title"),
  "notification-sound": spot("appearance", "settings.notificationSound.title"),
  "open-at-login": spot("appearance", "settings.openAtLogin.title"),
  "voice-engine": spot("voice", "voice.services.dictation"),
  "voice-language": spot("voice", "settings.voice.language"),
  "voice-test": spot("voice", "settings.voice.test"),
  "voice-cleanup": spot("voice", "settings.voice.cleanup"),
  "call-progress": spot("voice", "settings.voice.progress"),
  workspaces: spot("computer", "settings.docs.ws.title"),
  devices: spot("computer", "settings.devices.title"),
  "home-device": spot("computer", "settings.home.device"),
  "instant-events": spot("computer", "settings.instant.title"),
  "add-computer": spot("computer", "settings.computers.add"),
  "add-e2b": spot("computer", "settings.computers.addE2b"),
  "keep-awake": spot("computer", "settings.docs.advanced", "settings.awake.title"),
  "built-in-browser": spot("computer", "settings.docs.advanced", "settings.experimental.browser"),
  "add-login": spot("logins", "settings.vault.newItem", "settings.logins.add"),
  "connect-1password": spot("logins", "settings.vault.newItem", "settings.logins.onePassword.title"),
  "copy-vault": spot("logins", "settings.vault.copyTo"),
  contacts: spot("logins", "settings.vault.contacts.title"),
  "your-ai": spot("engines", "settings.simple.ai.yours"),
  "connect-ai": spot("engines", "onboarding.meet.connectAi"),
  "new-bot-model": spot("engines", "settings.newBotModel.title"),
  "new-bot-effort": spot("engines", "settings.newBotEffort.title"),
  "import-skills": spot("skills", "appSkills.import.row"),
  "skill-from-link": spot("skills", "appSkills.link.row"),
  "usage-display": spot("usage", "settings.usage.display.title"),
  "usage-breakdown": spot("usage", "settings.usage.breakdown"),
  attachments: spot("storage", "settings.attachments.title"),
  "whats-new": spot("updates", "whatsNew.title"),
  about: spot("updates", "settings.advanced.about.about"),
  shortcuts: spot("updates", "settings.advanced.about.shortcuts"),
  "save-logs": spot("updates", "settings.logs.save"),
  "advanced-mode": spot("advanced", "settings.advancedMode.title"),
  developer: spot("advanced", "settings.advancedTab.group.developer"),
  "archived-bots": spot("advanced", "settings.advanced.bots.archived"),
  "mcp-servers": spot("apps", "settings.advanced.apps.mcp"),
  "learn-skills": spot("apps", "settings.experimental.skillAuthoring"),
  "export-backup": spot("backups", "settings.w6c.backup.exportTitle"),
  "import-backup": spot("backups", "backup.import"),
} as const;

const PHONE_STEPS = {
  voice: ["settings.voice.title"],
  vault: ["mobile.settings.vault"],
  "add-login": ["mobile.settings.vault", "mobile.vault.addLogin"],
  contacts: ["mobile.settings.vault"],
  skills: ["settings.section.skills"],
  advanced: ["settings.pane.advanced"],
  "advanced-mode": ["settings.pane.advanced", "settings.advancedMode.title"],
  developer: ["settings.pane.advanced", "settings.advancedTab.group.developer"],
  updates: ["settings.simple.page.updates"],
  "whats-new": ["whatsNew.title"],
  theme: ["mobile.settings.phone"],
  language: ["mobile.settings.language"],
  notifications: ["mobile.settings.notifications"],
  workspaces: ["mobile.settings.workspaces"],
  "connect-apps": ["mobile.settings.connectors"],
} as const;

const SETTINGS = "settings.title";
const PHONE_SETTINGS = "mobile.home.you";
const BOT_TAB = "botPanel.tab.advanced";
const CHANNELS = ["botPanel.tab.details", "botPanel.section.channels"] as const;
const CONNECT_APPS = "connectApps.title";

type PanePlace = Exclude<(typeof SETTINGS_PANES)[number]["id"], "bots">;
type SpotPlace = keyof typeof SETTINGS_SPOTS;
type PagePlace = Exclude<keyof typeof PAGE_OPENED_BY_SECTION, "desktopWorkspaces">;
export type PlaceId = PanePlace | (typeof ADVANCED_PAGES)[number]["id"] | PagePlace | SpotPlace | `bot-${BotSettingsRow}` | "connect-apps";

type SpotLabel = (typeof SETTINGS_SPOTS)[SpotPlace]["steps"][number];
export type PlaceLabel =
  | typeof SETTINGS | typeof PHONE_SETTINGS | typeof BOT_TAB | (typeof CHANNELS)[number] | typeof CONNECT_APPS
  | (typeof SETTINGS_PANES)[number]["labelKey"] | (typeof ADVANCED_PAGES)[number]["labelKey"]
  | (typeof PAGE_OPENED_BY_SECTION)[keyof typeof PAGE_OPENED_BY_SECTION]["title"] | (typeof BOT_SETTINGS_LABELS)[BotSettingsRow]
  | SpotLabel | (typeof PHONE_STEPS)[keyof typeof PHONE_STEPS][number];

export type PlaceTarget =
  | { kind: "settings"; section: SettingsSection; labelOnPage?: PlaceLabel }
  | { kind: "bot"; row: BotSettingsRow }
  | { kind: "apps" };

export interface AppPlace {
  id: PlaceId;
  target: PlaceTarget;
  icon: (typeof SETTINGS_PANES)[number]["icon"] | "plug";
  path: readonly PlaceLabel[];
  steps: readonly PlaceLabel[];
  phonePath?: readonly PlaceLabel[];
}

function settingsPlace(id: PlaceId, section: SettingsSection, steps: readonly PlaceLabel[] = []): AppPlace {
  const [labelOnPage] = steps;
  const pane = SETTINGS_PANES.find((entry) => (entry.sections as readonly string[]).includes(section))!;
  const advancedPage = ADVANCED_PAGES.find((entry) => (entry.sections as readonly string[]).includes(section));
  const opened = section in PAGE_OPENED_BY_SECTION ? PAGE_OPENED_BY_SECTION[section as keyof typeof PAGE_OPENED_BY_SECTION] : undefined;
  const page = advancedPage ? [advancedPage.labelKey] : opened ? [...("fold" in opened ? [opened.fold] : []), opened.title] : [];
  const phone = id in PHONE_STEPS ? PHONE_STEPS[id as keyof typeof PHONE_STEPS] : pane.id === "voice" ? PHONE_STEPS.voice : undefined;
  return {
    id, icon: pane.icon, steps,
    target: { kind: "settings", section, ...(labelOnPage ? { labelOnPage } : {}) },
    path: [SETTINGS, pane.labelKey, ...page],
    ...(phone ? { phonePath: [PHONE_SETTINGS, ...phone] } : {}),
  };
}

const keys = <T extends object>(table: T) => Object.keys(table) as Array<keyof T & string>;

export const APP_PLACES: readonly AppPlace[] = [
  ...SETTINGS_PANES.flatMap((pane) => (pane.id === "bots" ? [] : [settingsPlace(pane.id, pane.sections[0])])),
  ...ADVANCED_PAGES.map((page) => settingsPlace(page.id, page.sections[0])),
  ...keys(PAGE_OPENED_BY_SECTION).flatMap((section) => (section === "desktopWorkspaces" ? [] : [settingsPlace(section, section)])),
  ...keys(SETTINGS_SPOTS).map((id) => settingsPlace(id, SETTINGS_SPOTS[id].section, SETTINGS_SPOTS[id].steps)),
  ...keys(BOT_SETTINGS_LABELS).map((row): AppPlace => ({ id: `bot-${row}`, target: { kind: "bot", row }, icon: "robot", path: row === "chatApps" ? CHANNELS : [BOT_TAB, BOT_SETTINGS_LABELS[row]], steps: [] })),
  { id: "connect-apps", target: { kind: "apps" }, icon: "plug", path: [CONNECT_APPS], steps: [], phonePath: [PHONE_SETTINGS, ...PHONE_STEPS["connect-apps"]] },
];

export const PLACE_LABELS: ReadonlySet<string> = new Set(APP_PLACES.flatMap((place) => [...place.path, ...place.steps, ...(place.phonePath ?? [])]));

const BY_ID = new Map<string, AppPlace>(APP_PLACES.map((place) => [place.id, place]));

export const appPlace = (id: PlaceId): AppPlace => BY_ID.get(id)!;

const PLACE_URL_PREFIX = "tako://settings/";

export const placeUrl = (id: PlaceId): string => PLACE_URL_PREFIX + id;

export function isPlaceUrl(value: string): boolean {
  return value.trim().toLowerCase().startsWith(PLACE_URL_PREFIX);
}

export function parsePlaceUrl(value: string): { place: AppPlace; otherBotId?: string } | null {
  if (!isPlaceUrl(value)) return null;
  const [id, query] = value.trim().slice(PLACE_URL_PREFIX.length).split("?", 2);
  const place = BY_ID.get(id!);
  const otherBotId = new URLSearchParams(query).get("bot");
  return place ? { place, ...(otherBotId ? { otherBotId } : {}) } : null;
}

type Translate = (label: PlaceLabel, params?: { name: string }) => string;

export function pathInWords(place: AppPlace, path: readonly PlaceLabel[], translate: Translate, botName: string): string {
  const words = path.map((label) => translate(label, { name: botName }));
  return (place.target.kind === "bot" ? [botName, ...words] : words).join(" › ");
}
