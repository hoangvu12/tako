import type { BotRecord } from "../store.ts";

type Where = "parcel" | "cloud-send part" | "own step" | "named beforehand" | "this device only" | "worked out again";

export const BOT_FIELDS: Record<keyof BotRecord, Where> = {
  access: "parcel", autoStartVps: "parcel", cloudBackend: "parcel", createdAt: "parcel", createdBy: "parcel", limitMode: "parcel", mainThreadChoice: "parcel", mascotFaceColor: "parcel",
  modelChosen: "parcel", onlyPeopleAdded: "parcel", packageBase: "parcel", peers: "parcel", readsOtherChats: "parcel", reportsTo: "parcel", suggestions: "parcel", visibility: "parcel",
  alwaysAllow: "cloud-send part", approvalMode: "cloud-send part", approvePeerComms: "parcel", avatarCrop: "parcel", avatarFocusX: "parcel", avatarFocusY: "parcel", avatarUrl: "cloud-send part", avatarZoom: "parcel",
  browser: "parcel", cacheKeepWarm: "parcel", chiefOfStaff: "cloud-send part", color: "parcel", composio: "parcel", connectorScopes: "parcel", connectorTools: "parcel", defaultBot: "cloud-send part", description: "parcel",
  fallback: "cloud-send part", helperModel: "parcel", hidden: "cloud-send part", installedPackage: "cloud-send part", look: "parcel", mascotBody: "parcel", mascotExpression: "parcel", mcpServers: "cloud-send part", mcpServersOff: "parcel", memoryEnabled: "parcel",
  memoryUpkeep: "parcel", modelSelection: "cloud-send part", name: "cloud-send part", notifications: "parcel", outbound: "parcel", emailReview: "parcel", parkDirectMessages: "parcel", pinned: "parcel", playbooks: "parcel", projects: "parcel",
  recordBrowserSteps: "parcel", replyStyle: "parcel", section: "parcel", sidebarHidden: "parcel", skillsOff: "parcel", skillsOn: "own step", soul: "cloud-send part", speakReplies: "parcel", takoBody: "parcel", threadsUse: "parcel", title: "parcel",
  toolScope: "parcel", voice: "parcel", voiceNotes: "parcel", voiceSpeed: "parcel", voiceLanguage: "parcel", welcomed: "parcel", xResearch: "parcel",
  id: "own step", threadId: "own step", tasks: "own step", pinnedMessageId: "own step", rewound: "own step", unread: "own step", computer: "own step", vpsAlias: "own step", movedTo: "own step",
  browserProfile: "named beforehand", cwd: "named beforehand",
  activity: "this device only", approvalGrant: "this device only", busy: "this device only", lastProfileRequestId: "this device only", lastTeamSetupReceipt: "this device only", resumeCursors: "this device only", soulDrift: "this device only", soulHash: "this device only",
  autoApprove: "worked out again", mainThreadId: "worked out again", waitingForTeammates: "worked out again", yourAccess: "worked out again",
};
