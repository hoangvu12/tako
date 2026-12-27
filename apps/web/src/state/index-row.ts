import type { Bot, BotAnnouncement } from "./store";
import { withTaskSettings } from "./thread-stamps";

type OptionalField = { [Key in keyof Bot]-?: undefined extends Bot[Key] ? Key : never }[keyof Bot];
type ClearedBy = "any row" | "full record" | "own record" | "never";

const CLEARED_BY: Record<OptionalField, ClearedBy> = {
  section: "any row", movedTo: "any row", hidden: "any row", pinned: "any row", mainThreadId: "any row",
  engineSkills: "any row", skillsOff: "any row", look: "any row", takoBody: "any row", mascotFaceColor: "any row",
  mascotExpression: "any row", mascotBody: "any row", avatarUrl: "any row", avatarCrop: "any row", avatarZoom: "any row",
  avatarFocusX: "any row", avatarFocusY: "any row",
  learningsUnseen: "any row",

  soul: "full record", soulDrift: "full record", projects: "full record",
  toolScope: "full record", computer: "full record", cloudBackend: "full record", autoStartVps: "full record", vpsAlias: "full record", cwd: "full record",
  autoApprove: "full record", approvalMode: "full record", alwaysAllow: "full record", approvePeerComms: "full record", peers: "full record",
  speakReplies: "full record", replyStyle: "full record", voice: "full record", voices: "full record", voiceSpeed: "full record", voiceLanguage: "full record", voiceNotes: "full record",
  xResearch: "full record", memoryEnabled: "full record", readsOtherChats: "full record",
  composio: "full record", connectorTools: "full record", connectorScopes: "full record", outbound: "full record", emailReview: "full record",
  fallback: "full record", limitMode: "full record", threadsUse: "full record", cacheKeepWarm: "full record", helperModel: "full record",
  browser: "full record", browserProfile: "full record", recordBrowserSteps: "full record", mcpServers: "full record", mcpServersOff: "full record",
  installedPackage: "full record", pinnedMessageId: "full record", fromIndex: "full record", recordStale: "full record",

  defaultBot: "own record", sidebarHidden: "own record", chiefOfStaff: "own record", welcomed: "own record",

  device: "never", deviceOffline: "never", tasks: "never",
  busy: "never", activity: "never", turnStartedAt: "never", waitingForTeammates: "never", waitingOnStarted: "never",
  hasMore: "never", awaitingThreadSnapshot: "never", transcriptLoaded: "never", transcriptStale: "never",
  previewMessages: "never", switchingTo: "never", activeLeafId: "never",
};

export function clearedSettings(incoming: BotAnnouncement, current: Bot): Partial<Bot> {
  const clears = new Set<ClearedBy | undefined>(["any row"]);
  if (!incoming.fromIndex) clears.add("full record");
  if (!incoming.fromIndex && !current.device) clears.add("own record");
  const gone = Object.keys(current).filter((key) => !(key in incoming) && clears.has(CLEARED_BY[key as OptionalField]));
  return { ...Object.fromEntries(gone.map((key) => [key, undefined])), fromIndex: incoming.fromIndex && current.fromIndex };
}

export function withSettingsHeld(listed: Bot, current: Bot | undefined): Bot {
  if (!listed.fromIndex || !current || current.fromIndex) return listed;
  const settings = Object.fromEntries(Object.entries(current).filter(([key]) => (CLEARED_BY[key as OptionalField] ?? "full record") === "full record"));
  return { ...settings, ...listed, tasks: listed.tasks && withTaskSettings(current.tasks, listed.tasks), fromIndex: undefined, recordStale: true };
}

export function clearDeviceOfOwnBot(frame: BotAnnouncement): BotAnnouncement {
  const livesElsewhere = "deviceOffline" in frame;
  return livesElsewhere ? frame : { ...frame, device: undefined, deviceOffline: undefined };
}
