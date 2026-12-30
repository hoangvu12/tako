import { BOT_FIELDS } from "../../device-move/bot-fields.ts";
import { action, answers, no, person, tool } from "./answers.ts";

const BEFORE = "bot field ";
export const botField = (way: string): string | null => (way.startsWith(BEFORE) ? way.slice(BEFORE.length) : null);
const fields = (names: string): string[] => names.split(" ").map((name) => BEFORE + name);

export const botFieldWays = (): string[] => fields(Object.keys(BOT_FIELDS).join(" "));

export const BOT_FIELD_ANSWERS = answers(
  [action("bot.set-auto-start-vps"), fields("autoStartVps")],
  [action("bot.set-cloud-backend"), fields("cloudBackend")],
  [action("bot.set-limit-mode"), fields("limitMode")],
  [action("bot.set-threads-use"), fields("threadsUse")],
  [action("bot.set-engine-skills"), fields("engineSkills")],
  [action("bot.set-main-thread"), fields("mainThreadChoice")],
  [action("bot.set-peers"), fields("peers")],
  [action("bot.set-reads-other-chats"), fields("readsOtherChats")],
  [action("bot.set-avatar"), fields("avatarCrop avatarFocusX avatarFocusY avatarUrl avatarZoom")],
  [action("bot.set-browser"), fields("browser")],
  [action("bot.set-cache-keep-warm"), fields("cacheKeepWarm")],
  [action("bot.set-chief"), fields("chiefOfStaff")],
  [action("bot.set-color"), fields("color")],
  [action("bot.set-composio"), fields("composio")],
  [action("bot.set-connector-scopes"), fields("connectorScopes")],
  [action("bot.set-connector-tools"), fields("connectorTools")],
  [action("bot.set-title"), fields("description title")],
  [action("bot.set-fallback"), fields("fallback")],
  [action("bot.set-helper-model"), fields("helperModel")],
  [action("bot.hide"), fields("hidden")],
  [action("bot.set-look"), fields("look mascotExpression mascotFaceColor takoBody")],
  [action("bot.set-mcp-servers"), fields("mcpServers mcpServersOff")],
  [action("bot.set-memory"), fields("memoryEnabled")],
  [action("bot.set-model"), fields("modelSelection")],
  [action("bot.set-name"), fields("name")],
  [action("bot.set-notifications"), fields("notifications")],
  [action("bot.set-park-direct-messages"), fields("parkDirectMessages")],
  [action("bot.set-pinned"), fields("pinned")],
  [action("bot.set-record-browser-steps"), fields("recordBrowserSteps")],
  [action("bot.set-reply-style"), fields("replyStyle")],
  [action("bot.set-section"), fields("section")],
  [action("bot.set-sidebar-hidden"), fields("sidebarHidden")],
  [action("bot.set-soul"), fields("soul")],
  [action("bot.set-voice"), fields("speakReplies voice voices voiceLanguage voiceNotes voiceSpeed")],
  [action("bot.set-tool-scope"), fields("toolScope")],
  [action("bot.set-x-research"), fields("xResearch")],
  [action("bot.pin-message"), fields("pinnedMessageId")],
  [action("bot.mark-unread"), fields("unread")],
  [action("bot.set-vps-alias"), fields("vpsAlias")],
  [action("bot.set-browser-profile"), fields("browserProfile")],
  [action("bot.set-cwd"), fields("cwd")],
  [tool("manage_bot_skills"), fields("skillsOff")],
  [person({ place: "bot-approvals" }, "how much a bot may do without asking is the person's to choose"), fields("approvals")],
  [no("the server writes it down as it works"), fields("activity archivedAt busy createdAt defaultBot id lastProfileRequestId lastTeamSetupReceipt mainThreadId modelChosen movedTo pausedByArchive resumeCursors rewound soulDrift soulHash threadId waitingForTeammates welcomed")],
  [no("the server sets it when a bot holds something back for review; opening Review learnings clears it"), fields("learningsUnseen")],
  [no("the server counts what a bot holds back for review; Approve and Reject on Review learnings change it"), fields("learningsWaiting")],
  [no("the list the thread Actions change"), fields("tasks")],
  [no("comes with an installed team or bot package"), fields("installedPackage playbooks")],
);
