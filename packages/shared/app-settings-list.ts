import type { SETTINGS_PANES } from "./app-places.ts";
import type { CheckInChange } from "./check-in.ts";
import type { SyncedUiPref } from "./synced-prefs.ts";
import type { ProjectChange } from "./projects.ts";
import type { ClearingRules } from "./worktree-clearing.ts";
import type { WireBot } from "./wire.ts";

export type SettingShows<Label extends string = string> = "switch" | "text" | "long" | "model" | "named" | "language" | "capitalized" | Readonly<Record<string, Label>>;

export interface AppSetting<Label extends string = string> {
  label: Label;
  inTitle?: Label;
  settingsPage?: Label & ((typeof SETTINGS_PANES)[number]["labelKey"] | "settings.profile.title");
  shows: SettingShows<Label>;
  whenUnset?: unknown;
  emptyLabel?: Label;
  alwaysAsks?: true;
  cannotUndoBecause?: string;
}

export interface NotOnCard { notOnCard: string }

export type ListedSetting<Label extends string = string> = AppSetting<Label> | NotOnCard;

export type ListOf<T> = { readonly [Key in keyof Required<T>]: ListedSetting | { fields: ListOf<NonNullable<T[Key]>> } };

const GENERAL = "settings.section.general";
const COMPUTER = "settings.simple.page.computer";
const MODELS = "settings.pane.models";
const VOICE = "settings.voice.title";
const ADVANCED = "settings.pane.advanced";

const KEY = { notOnCard: "a key, with its own card" } as const;
const NO_ROW = { notOnCard: "Settings has no row for it" } as const;
const STATE = { notOnCard: "what the bot is or does now, not a setting" } as const;
const SIDEBAR = { notOnCard: "how the sidebar is arranged" } as const;
const OWN_ACTIONS = { notOnCard: "changed one by one with Actions of its own" } as const;

export const BOT_SETTINGS = {
  name: { label: "botSettings.identity.name", shows: "text", whenUnset: "" },
  title: { label: "botSettings.identity.title", shows: "text", whenUnset: "" },
  description: { label: "botSettings.identity.blurb", shows: "text", whenUnset: "" },
  soul: { label: "botSettings.simple.instructions", shows: "long", whenUnset: "" },
  replyStyle: { label: "botSettings.replyStyle.title", shows: { default: "botSettings.replyStyle.default", conversational: "botSettings.replyStyle.conversational" }, whenUnset: "default" },
  modelSelection: { label: "botPanel.sheet.mainAi", shows: "model" },
  fallback: { label: "botPanel.backups.title", shows: "model", whenUnset: null, emptyLabel: "botPanel.backupModel.automatic" },
  limitMode: { label: "botPanel.limitMode.title", shows: { wait: "botPanel.limitMode.wait", ask: "botPanel.limitMode.ask", free: "botPanel.limitMode.free" }, whenUnset: "wait" },
  threadsUse: { label: "appSkills.threads.title", shows: { engine: "appSkills.threads.engine", bot: "appSkills.threads.bot" }, whenUnset: "engine" },
  engineSkills: { label: "appSkills.engine.title", inTitle: "appSkills.engine.inTitle", shows: "switch", whenUnset: true },
  color: { label: "botPanel.avatar.colour", shows: {
    green: "mascotColor.green", blue: "mascotColor.blue", red: "mascotColor.red", orange: "mascotColor.orange", purple: "mascotColor.purple", cyan: "mascotColor.cyan",
    pink: "mascotColor.pink", yellow: "mascotColor.yellow", teal: "mascotColor.teal", coral: "mascotColor.coral", brown: "mascotColor.brown", silver: "mascotColor.silver",
    chrome: "mascotColor.chrome", plum: "mascotColor.plum", lavender: "mascotColor.lavender", indigo: "mascotColor.indigo", lime: "mascotColor.lime", grey: "mascotColor.grey",
  } },
  look: { label: "botPanel.avatar.item", shows: { plain: "botPanel.none" }, whenUnset: "plain" },
  takoBody: { label: "botPanel.avatar.body", shows: "capitalized", whenUnset: "regular" },
  mascotExpression: { label: "botPanel.avatar.face", shows: "capitalized", whenUnset: null, emptyLabel: "botPanel.backupModel.automatic" },
  voice: { label: "voice.title", shows: "text", whenUnset: "", emptyLabel: "voice.installDefault" },
  voices: { label: "voice.bot.voice", shows: "named", whenUnset: null, emptyLabel: "botPanel.voice.default" },
  voiceSpeed: { label: "botPanel.voice.speed", shows: "text", whenUnset: null, emptyLabel: "botPanel.voice.default" },
  voiceLanguage: { label: "botPanel.voice.language", shows: "text", whenUnset: "auto" },
  speakReplies: { label: "voice.readReplies", shows: "switch", whenUnset: false },
  voiceNotes: { label: "voice.notes", shows: "switch", whenUnset: true },
  notifications: { label: "voice.notifications.title", shows: "switch", whenUnset: true },
  memoryEnabled: { label: "botSettings.sections.memory", shows: "switch", whenUnset: true },
  xResearch: { label: "botPanel.sheet.research", shows: "switch", whenUnset: true },
  browser: { label: "botAccess.browser.title", shows: "switch", whenUnset: true },
  recordBrowserSteps: { label: "botAccess.recordSteps.title", shows: "switch", whenUnset: false },
  composio: { label: "botPanel.sheet.appsRow", shows: "switch", whenUnset: true },
  connectorScopes: { label: "botAccess.scopes.limitLabel", shows: "long", whenUnset: null, alwaysAsks: true },
  connectorTools: { label: "botAccess.grants.header", shows: "long", whenUnset: null, alwaysAsks: true },
  toolScope: { label: "botAccess.tools.title", shows: "long", whenUnset: null, alwaysAsks: true },
  mcpServers: { label: "settings.advanced.apps.mcp", shows: "long", whenUnset: null, alwaysAsks: true },
  mcpServersOff: { label: "botPanel.sheet.serverOffHere", shows: "long", whenUnset: null, alwaysAsks: true },
  autoStartVps: { label: "botAccess.cloud.startVps", shows: "switch", whenUnset: true },
  cwd: { label: "botPanel.page.folder", shows: "text", whenUnset: null, emptyLabel: "botPanel.ui.botAccessFolderPrivate", alwaysAsks: true },
  section: { label: "botPanel.page.team", shows: "text", whenUnset: null, emptyLabel: "sidebar.grok.unassigned" },
  peers: { label: "botPanel.sheet.peers", shows: "named", whenUnset: null, emptyLabel: "model.picker.allBots", alwaysAsks: true },
  readsOtherChats: { label: "permissions.readsOtherChats.title", shows: "switch", whenUnset: true, alwaysAsks: true },
  chiefOfStaff: { label: "botPanel.ui.permissionsChiefTitle", shows: "switch", whenUnset: false, alwaysAsks: true, cannotUndoBecause: "the bot that was Chief before lost the role" },

  approvals: { notOnCard: "only the person changes it" },
  avatarUrl: { notOnCard: "a picture, not a value" },
  avatarCrop: { notOnCard: "a picture, not a value" },
  avatarZoom: { notOnCard: "a picture, not a value" },
  avatarFocusX: { notOnCard: "a picture, not a value" },
  avatarFocusY: { notOnCard: "a picture, not a value" },
  mascotFaceColor: { label: "botIdentity.faceColor", shows: { white: "botIdentity.faceColor.white", black: "botIdentity.faceColor.black" }, whenUnset: null, emptyLabel: "botIdentity.faceColor.default" },
  mascotBody: { notOnCard: "read from older versions only" },
  cloudBackend: { notOnCard: "there is one cloud backend" },
  vpsAlias: { notOnCard: "moves the bot's desktop to another server, with its own card" },
  browserProfile: { notOnCard: "whose sign-ins the bot uses, with its own card" },
  parkDirectMessages: NO_ROW,
  cacheKeepWarm: NO_ROW,
  helperModel: NO_ROW,
  skillsOff: OWN_ACTIONS,
  playbooks: OWN_ACTIONS,
  installedPackage: STATE,
  pinned: SIDEBAR,
  hidden: SIDEBAR,
  pausedByArchive: STATE,
  sidebarHidden: SIDEBAR,
  unread: STATE,
  learningsUnseen: STATE,
  learningsWaiting: STATE,
  pinnedMessageId: STATE,
  id: STATE,
  threadId: STATE,
  mainThreadId: STATE,
  tasks: STATE,
  soulHash: STATE,
  soulDrift: STATE,
  waitingForTeammates: STATE,
  rewound: STATE,
  movedTo: STATE,
  createdAt: STATE,
  defaultBot: STATE,
  welcomed: STATE,
  busy: STATE,
  activity: STATE,
} as const satisfies ListOf<WireBot>;

const TALKING = { casual: "settings.talkingStyle.casual", warm: "settings.talkingStyle.warm", native: "settings.talkingStyle.native" } as const;
const EFFORT = {
  none: "model.effort.none", low: "model.effort.low", medium: "model.effort.medium", high: "model.effort.high", xhigh: "model.effort.xhigh", max: "model.effort.max",
} as const;
const advanced = <const Label extends string>(label: Label) => ({ label, settingsPage: ADVANCED, shows: "switch" }) as const;

const KEEP = { uncommitted: "settings.worktrees.keep.uncommitted", "any-file": "settings.worktrees.keep.any-file", tracked: "settings.worktrees.keep.tracked" } as const;
const CLEARING = {
  deleted: { label: "settings.worktrees.card.deleted", shows: "switch", whenUnset: false },
  merged: { label: "settings.worktrees.card.merged", shows: "switch", whenUnset: false },
  quietDays: { label: "settings.worktrees.card.quiet", shows: "text", whenUnset: null, emptyLabel: "botPanel.sheet.off" },
  archivedDays: { label: "settings.worktrees.card.archived", shows: "text", whenUnset: null, emptyLabel: "botPanel.sheet.off" },
  unchanged: { label: "settings.worktrees.card.unchanged", shows: "switch", whenUnset: false },
  keepWith: { label: "settings.worktrees.keep", shows: KEEP, whenUnset: "uncommitted" },
} as const satisfies Record<keyof ClearingRules, AppSetting>;

export const PROJECT_SETTINGS = {
  name: { label: "settings.project.name", shows: "text" },
  setupCommand: { label: "settings.project.setupCommand", shows: "text", whenUnset: null, emptyLabel: "botPanel.none" },
  clearing: { label: "settings.worktrees.clear", shows: { off: "botPanel.sheet.off", own: "settings.project.ownRules" }, whenUnset: null, emptyLabel: "settings.project.sameAsComputer" },
  clearingRules: CLEARING,
} as const satisfies Record<keyof ProjectChange, AppSetting | Record<string, AppSetting>>;

export const CONFIG_SETTINGS = {
  mainBotId: { notOnCard: "changed at an address of its own, /api/main-bot" },
  language: { label: "settings.language.title", settingsPage: GENERAL, shows: "language", whenUnset: "", emptyLabel: "settings.language.system" },
  talkingStyle: { label: "settings.talkingStyle.title", settingsPage: GENERAL, shows: TALKING, whenUnset: "warm" },
  defaultModelSelection: { label: "settings.newBotModel.title", settingsPage: MODELS, shows: "model" },
  newBots: { fields: { effort: { label: "settings.newBotModel.title", settingsPage: MODELS, shows: EFFORT, whenUnset: null, emptyLabel: "settings.newBotEffort.default" } } },
  newBotDefaults: { label: "settings.advanced.bots.defaults", settingsPage: "settings.pane.bots", shows: "long", alwaysAsks: true },
  automaticRecovery: { label: "settings.recovery.title", settingsPage: MODELS, shows: "model", whenUnset: { enabled: false }, emptyLabel: "botPanel.sheet.off" },
  anthropic: { fields: { key: KEY, url: KEY, everyClaudeBot: { label: "keys.anthropic.everyBot", settingsPage: MODELS, shows: "switch", whenUnset: true } } },
  profile: { fields: {
    name: { label: "settings.profile.nameLabel", settingsPage: "settings.profile.title", shows: "text", whenUnset: "" },
    aboutMe: { label: "settings.profile.forBots", settingsPage: "settings.profile.title", shows: "long", whenUnset: "" },
    email: NO_ROW,
    avatarUrl: { notOnCard: "a picture, not a value" },
    accountName: { notOnCard: "read from the person's account" },
  } },
  tts: { fields: {
    provider: { label: "voice.engine", settingsPage: VOICE, shows: { elevenlabs: "voice.elevenlabs.label", fish: "voice.fish.label", xai: "voice.grok.label", chatterbox: "voice.chatterboxLocal", system: "voice.macBuiltIn" }, cannotUndoBecause: "every bot's own voice was cleared with it" },
    voice: { label: "voice.title", settingsPage: VOICE, shows: "text", whenUnset: "" },
    model: { label: "settings.voice.model", settingsPage: VOICE, shows: "text", whenUnset: "" },
    fishModel: { label: "voice.fish.model", settingsPage: VOICE, shows: "text", whenUnset: "s2.1-pro" },
    baseUrl: { label: "voice.chatterboxServer", settingsPage: VOICE, shows: "text", whenUnset: "", alwaysAsks: true },
    key: KEY, fishKey: KEY, geminiKey: KEY, deepgramKey: KEY, cartesiaKey: KEY, assemblyAiKey: KEY,
  } },
  features: { fields: {
    quickUpdates: { label: "settings.quickUpdates.title", settingsPage: GENERAL, shows: "switch" },
    compactIdleChats: { label: "settings.compactIdleChats.title", settingsPage: GENERAL, shows: "switch" },
    browser: { label: "settings.experimental.browser", settingsPage: COMPUTER, shows: "switch" },
    skillAuthoring: advanced("settings.experimental.skillAuthoring"),
    advancedMode: advanced("settings.advancedMode.title"),
    advancedSteps: advanced("settings.advancedTab.steps"),
    threadSteps: advanced("settings.advancedTab.threadSteps"),
    advancedModelName: advanced("settings.advancedTab.model"),
    advancedTurnUsage: advanced("settings.advancedTab.usage"),
    advancedTurnTiming: advanced("settings.advancedTab.timing"),
    advancedStopStep: advanced("settings.advancedTab.stopStep"),
    advancedStopInComposer: advanced("settings.advancedTab.stopButton"),
    oneControlTool: advanced("settings.advancedTab.quicker"),
    advancedTrace: advanced("settings.advancedTab.trace"),
    acpPlanLines: advanced("settings.advancedTab.plans"),
    showToolCalls: NO_ROW,
    replySources: NO_ROW,
    llmThreadTitles: NO_ROW,
    smartSetupChoices: NO_ROW,
    agentsToolBridge: NO_ROW,
    routineWakeAgain: NO_ROW,
  } },
  browserEngine: { notOnCard: "how bots' browsers run, with its own card" },
  browserProfiles: { notOnCard: "deleting one erases its sign-ins, so it keeps its own card" },
  vps: { notOnCard: "how the server's desktops run, with its own card" },
  xai: KEY, mistral: KEY, cerebras: KEY, treg: KEY, groq: KEY, greenference: KEY, meta: KEY, deepseek: KEY, openai: KEY, openrouter: KEY,
  openaiCompat: KEY, opencodeGo: KEY,
  instances: OWN_ACTIONS,
  voiceInput: { notOnCard: "what listens on each device, chosen there" },
  voice: { fields: {
    callService: { label: "voice.services.calls", settingsPage: VOICE, shows: "text", whenUnset: null, emptyLabel: "voice.use.none" },
    callPreset: OWN_ACTIONS, presets: OWN_ACTIONS,
    dictationHears: NO_ROW,
    language: { label: "voice.use.language", settingsPage: VOICE, shows: "text", whenUnset: "auto", emptyLabel: "voice.use.automatic" },
    readTypedReplies: NO_ROW,
    idleMinutes: NO_ROW,
    models: NO_ROW, pause: NO_ROW, words: NO_ROW,
    ownServerUrl: NO_ROW,
    ownServerModel: NO_ROW,
    sarvamKey: KEY, sonioxKey: KEY, ownServerKey: KEY,
    elevenLabsUses: NO_ROW, elevenLabsTako: NO_ROW, elevenLabsOwn: NO_ROW,
  } },
  mcpServers: OWN_ACTIONS,
  onboarding: { notOnCard: "how far the first run got" },
  defaultModelChosen: { notOnCard: "set by the server beside defaultModelSelection" },
  customDomain: NO_ROW,
  cliStartup: NO_ROW,
  decisions: NO_ROW,
  worktrees: { fields: { folder: { label: "settings.worktrees.folderTitle", settingsPage: COMPUTER, shows: "text", whenUnset: null, emptyLabel: "settings.worktrees.own" }, ...CLEARING } },
  loopGuard: NO_ROW,
  permissions: { fields: { mode: { notOnCard: "only the person changes it" }, checkingModel: { notOnCard: "only the person changes it" }, rules: { notOnCard: "a bot proposes one rule at a time with its own Action; the person edits the lists" } } },
  mcp: NO_ROW,
  threads: NO_ROW,
  context: NO_ROW,
  helper: NO_ROW,
} as const;

const ON_OR_OFF = { 1: "botPanel.sheet.on", 0: "botPanel.sheet.off" } as const;

export const SCREEN_SETTINGS = {
  "tako-skin": { label: "settings.theme.title", settingsPage: GENERAL, shows: { system: "settings.simple.theme.system", grok: "settings.theme.light", "grok-dark": "settings.theme.dark" }, whenUnset: null, emptyLabel: "settings.simple.theme.system" },
  "tako-font": { label: "settings.font.title", settingsPage: GENERAL, shows: { skin: "settings.font.theme", system: "settings.language.system" }, whenUnset: null, emptyLabel: "settings.font.theme" },
  "tako-chat-width": { label: "settings.chatWidth.title", settingsPage: GENERAL, shows: { standard: "settings.chatWidth.standard", wide: "settings.chatWidth.wide", full: "settings.chatWidth.full" }, whenUnset: null, emptyLabel: "settings.chatWidth.standard" },
  "tako-send-key": { label: "settings.sendKey.title", settingsPage: GENERAL, shows: "capitalized", whenUnset: "enter" },
  "tako-language": { label: "settings.language.title", settingsPage: GENERAL, shows: "language", whenUnset: null, emptyLabel: "settings.language.system" },
  "tako-follow-up-v2": { label: "settings.followUp.title", settingsPage: GENERAL, shows: { steer: "settings.followUp.steer", queue: "settings.followUp.queue" }, whenUnset: "steer" },
  "tako-finished-notifications": { label: "settings.deviceNotifications.title", settingsPage: GENERAL, shows: ON_OR_OFF, whenUnset: "1" },
  "tako-notification-sounds": { label: "settings.notificationSound.title", settingsPage: GENERAL, shows: ON_OR_OFF, whenUnset: "1" },
  "tako-notification-sound": { label: "settings.notificationSound.title", settingsPage: GENERAL, shows: {
    "open-blip": "settings.notificationSound.openBlip", tick: "settings.notificationSound.tick", "double-tick": "settings.notificationSound.doubleTick",
    "chime-a": "settings.notificationSound.chimeA", "chime-b": "settings.notificationSound.chimeB",
  }, whenUnset: "chime-b" },
  "tako-show-run-card": NO_ROW,
  "tako-color-user-bubbles": NO_ROW,
  "tako-halloween-dress": NO_ROW,
  "tako.sidebarDensity": SIDEBAR,
  "tako.sidebarCollapsedSections.v1": SIDEBAR,
  "tako.sidebarSectionOrder.v1": SIDEBAR,
  "tako.sidebarSectionOrder.simple.v1": SIDEBAR,
  "tako.starredModels.v1": NO_ROW,
  "tako.aiOrder.v1": NO_ROW,
} as const satisfies Record<SyncedUiPref, ListedSetting>;

export const DEVICE_SETTINGS = {
  name: { label: "settings.devices.name", shows: "text" },
  alwaysOn: { label: "settings.devices.alwaysOn", shows: "switch" },
} as const satisfies Record<string, AppSetting>;

export const DESKTOP_SETTINGS = {
  "open-at-login": { on: { label: "settings.openAtLogin.title", settingsPage: GENERAL, shows: "switch" } },
  "app-menu-entry": { on: { label: "settings.appMenuEntry.title", settingsPage: GENERAL, shows: "switch" } },
  "island-and-dock": {
    island: { label: "settings.ambient.island.title", settingsPage: GENERAL, shows: "switch" },
    dock: { label: "settings.ambient.dock.title", settingsPage: GENERAL, shows: "switch" },
    size: { label: "settings.ambient.size.title", settingsPage: GENERAL, shows: { small: "settings.ambient.size.small", medium: "settings.ambient.size.medium", large: "settings.ambient.size.large" } },
    display: { label: "settings.ambient.display.title", settingsPage: GENERAL, shows: { active: "settings.ambient.display.active", "built-in": "settings.ambient.display.built-in", main: "settings.ambient.display.main" } },
  },
  "talk-shortcut": {
    enabled: { label: "settings.talk.title", settingsPage: GENERAL, shows: "switch" },
    key: { label: "settings.talk.keyAria", settingsPage: GENERAL, shows: "capitalized" },
  },
  "point-shortcut": {
    enabled: { label: "settings.point.title", settingsPage: GENERAL, shows: "switch" },
    key: { label: "settings.point.keyAria", settingsPage: GENERAL, shows: "capitalized" },
  },
  "phone-keep-awake": { on: { label: "remote.keepAwake", settingsPage: COMPUTER, shows: "switch" } },
  "keep-awake": {
    keepAwake: { label: "automations.wake", settingsPage: COMPUTER, shows: "switch" },
    pluggedIn: { label: "routines.sleep.awake", settingsPage: COMPUTER, shows: "switch" },
  },
  "shared-files/outputs": { enabled: { notOnCard: "what other devices may read here, with its own card" } },
  "workspaces/color": { swatch: NO_ROW },
  "local-control": { on: { notOnCard: "lets bots use this computer, with its own card" } },
} as const satisfies Record<string, Record<string, ListedSetting>>;

export const HOME_SETTING = { label: "settings.home.device", settingsPage: COMPUTER, shows: "named" } as const satisfies AppSetting;
export const MAIN_BOT_SETTING = { label: "sidebar.grok.mainBot", shows: "named", whenUnset: null, emptyLabel: "botPanel.backupModel.automatic" } as const satisfies AppSetting;
export const INSTANT_EVENTS_SETTING = { label: "settings.instant.title", settingsPage: COMPUTER, shows: "switch" } as const satisfies AppSetting;
export const CHECK_IN_SETTINGS = {
  enabled: { label: "server.checkIn.title", shows: "switch" },
  looksPerDay: { label: "server.checkIn.looksPerDay", shows: { 12: "server.checkIn.looksPerDay.twelve", 3: "server.checkIn.looksPerDay.three", 1: "server.checkIn.looksPerDay.one" } },
} as const satisfies Record<keyof CheckInChange, AppSetting>;
export const BOT_DEVICE_SETTING = { label: "deviceMenu.device", shows: "named" } as const satisfies AppSetting;

type Labels<T> = T extends { label: infer Label extends string; shows: infer Shows }
  ? Label | (T extends { inTitle: infer Title extends string } ? Title : never) | (T extends { emptyLabel: infer Empty extends string } ? Empty : never) | (T extends { settingsPage: infer Place extends string } ? Place : never) | (Shows extends string ? never : Extract<Shows[keyof Shows], string>)
  : T extends { notOnCard: string } ? never
    : T extends object ? { [Key in keyof T]: Labels<T[Key]> }[keyof T] : never;

const EVERY_LIST = {
  bot: BOT_SETTINGS, config: CONFIG_SETTINGS, screen: SCREEN_SETTINGS, device: DEVICE_SETTINGS, desktop: DESKTOP_SETTINGS, "check-in": CHECK_IN_SETTINGS, project: PROJECT_SETTINGS,
  "main-bot": { botId: MAIN_BOT_SETTING }, home: { home: HOME_SETTING }, "instant-events": { on: INSTANT_EVENTS_SETTING }, "bot-device": { deviceId: BOT_DEVICE_SETTING },
} as const;
const VALUE_LABELS = ["botPanel.sheet.on", "botPanel.sheet.off", "botPanel.none", "vpsLink.device.computer"] as const;
export type SettingLabel = Labels<typeof EVERY_LIST> | (typeof VALUE_LABELS)[number];

const isGroup = (entry: object): entry is Record<string, object> => !("label" in entry) && !("notOnCard" in entry);

export function flat(prefix: string, list: object): Array<[string, ListedSetting<SettingLabel>]> {
  return Object.entries(list).flatMap(([name, entry]: [string, object]) => {
    if (!isGroup(entry)) return [[`${prefix}.${name}`, entry as ListedSetting<SettingLabel>]];
    return flat(`${prefix}.${name}`, "fields" in entry ? entry.fields! : entry);
  });
}

const EVERY = new Map(Object.entries(EVERY_LIST).flatMap(([name, list]) => flat(name, list)));

export function appSetting(id: string): AppSetting<SettingLabel> | undefined {
  const listed = EVERY.get(id);
  return listed && "label" in listed ? listed : undefined;
}

export const SETTING_LABELS: readonly SettingLabel[] = [
  ...VALUE_LABELS,
  ...[...EVERY.values()].flatMap((entry) => ("label" in entry ? [entry.label, ...(entry.inTitle ? [entry.inTitle] : []), ...(entry.emptyLabel ? [entry.emptyLabel] : []), ...(entry.settingsPage ? [entry.settingsPage] : []), ...(typeof entry.shows === "object" ? Object.values(entry.shows) : [])] : [])),
];
