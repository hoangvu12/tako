import type { ActionKind } from "./action-kinds.ts";
import { buysWithApp, sendsWithApp, type AppCall } from "./app-calls.ts";
import { appMailOf } from "./app-mail.ts";
import type { WireEvent } from "./bot-work.ts";
import type { AppEffect } from "./connected-apps.ts";
import type { EmailToolName } from "./email.ts";
import { messageReviewOf } from "./message-review.ts";
import type { CardRuleField } from "./permission-rules.ts";
import { nameIsCommand } from "./tool-name.ts";
import type { OptionCardData, WireMessage } from "./wire.ts";

export type ToolKind = ActionKind | "by what it calls";

export const BOT_TOOL_KINDS: Readonly<Record<string, ToolKind>> = {
  set_status: "app-note",
  send_message: "words",
  read_file: "look",
  coordinate_bots: "message-bot",
  submit_output: "message-bot",
  assignment_status: "look",
  assignment_control: "by what it calls",
  list_bots: "look",
  get_bot: "look",
  usage_limits: "look",
  run_tako_script: "by what it calls",
  checklist: "bot-card",
  react: "words",
  ask_about_blocked_step: "words",
  create_document: "file",
  update_document: "file",
  list_documents: "look",
  draw_design: "design",
  read_design: "look",
  export_design: "file",
  delete_design: "delete-data",
  select_computer: "by what it calls",
  list_threads: "look",
  close_thread: "message-bot",
  start_thread: "start-work",
  message_thread: "message-bot",
  read_thread: "look",
  stop_thread: "message-bot",
  list_engines: "look",
  list_models: "look",
  create_tracked_tasks: "small-change",
  list_tracked_tasks: "look",
  update_tracked_tasks: "small-change",
  vm_exec: "remote-command",
  attach_file: "file",
  show_html: "bot-card",
  show_ui: "bot-card",
  confirm_purchase: "buy",
  show_cards: "found",
  create_bot: "make-bot",
  list_team_setup: "look",
  list_team_library: "look",
  propose_team_setup: "make-bot",
  propose_bot_deletion: "delete-bot",
  request_credential: "type-secret",
  use_secret: "use-login",
  request_sign_in: "do-yourself",
  fill_login: "use-login",
  send_voice_note: "words",
  web_search_many: "look",
  read_pages: "look",
  x_search: "look",
  research_search: "look",
  research_endpoint: "look",
  research_call: "spending",
  message_person: "words",
  check_in_message: "words",
  check_in_hand_in: "app-note",
  check_in_read: "look",
  check_in_list: "own-memory",
  list_unread_notifications: "look",
  mark_notifications_read: "small-change",
  tell_me_about: "own-memory",
  keep_track: "own-memory",
  app_settings: "by what it calls",
  manage_tako: "look",
  tako_action: "by what it calls",
  manage_bot_skills: "by what it calls",
  connect_ai_key: "connection",
  chat_app_bots: "by what it calls",
  list_devices: "look",
  run_command: "remote-command",
  memory_update: "by what it calls",
  retry_thread: "message-bot",
  recall_memory: "look",
  vault_contact: "by what it calls",
  session_search: "look",
  trigger_info: "look",
  trigger: "by what it calls",
  delete_trigger: "delete-data",
  wait_until: "small-change",
  list_waits: "look",
  cancel_wait: "small-change",
  background_job: "by what it calls",
  propose_profile: "own-work",
  propose_model: "small-change",
  read_skill: "look",
  skills_list: "look",
  skill_manage: "own-work",
  mcp_server: "by what it calls",
};

export const APP_TOOL_KINDS: Readonly<Record<string, ToolKind>> = {
  find_app_actions: "look",
  read_app_action: "look",
  run_app_action: "by what it calls",
  connect_apps: "connect-app",
};

export const EMAIL_TOOL_KINDS: Readonly<Record<EmailToolName, ActionKind>> = {
  EMAIL_LIST_MAILBOXES: "look",
  EMAIL_LIST_MESSAGES: "look",
  EMAIL_SEARCH_MESSAGES: "look",
  EMAIL_READ_MESSAGE: "look",
  EMAIL_MOVE_MESSAGES: "app-change",
  EMAIL_ARCHIVE_MESSAGES: "app-change",
  EMAIL_MARK_MESSAGES: "app-change",
  EMAIL_SEND_MESSAGE: "message",
};

export const BROWSER_TOOL_KINDS: Readonly<Record<string, ToolKind>> = {
  agent_browser_skills_get: "look",
  agent_browser_tools_profiles: "look",
  agent_browser_open: "browser-look",
  agent_browser_back: "browser-look",
  agent_browser_forward: "browser-look",
  agent_browser_reload: "browser-look",
  agent_browser_close: "browser-move",
  agent_browser_tab_new: "browser-look",
  agent_browser_tab_list: "browser-look",
  agent_browser_tab_switch: "browser-look",
  agent_browser_tab_close: "browser-move",
  agent_browser_snapshot: "browser-look",
  agent_browser_read: "browser-look",
  agent_browser_screenshot: "browser-look",
  agent_browser_get_text: "browser-look",
  agent_browser_get_url: "browser-look",
  agent_browser_get_title: "browser-look",
  agent_browser_wait_ms: "browser-look",
  agent_browser_wait_for_load: "browser-look",
  agent_browser_wait_for_selector: "browser-look",
  agent_browser_wait_for_text: "browser-look",
  agent_browser_scroll: "browser-look",
  agent_browser_hover: "browser-move",
  agent_browser_type: "browser-move",
  agent_browser_fill: "browser-move",
  restart_browser: "browser-look",
  agent_browser_click: "browser-commit",
  agent_browser_press: "browser-commit",
  agent_browser_select: "browser-commit",
  agent_browser_check: "browser-commit",
  agent_browser_uncheck: "browser-commit",
  agent_browser_upload: "browser-commit",
  agent_browser_dialog: "browser-commit",
  agent_browser_eval: "browser-commit",
  agent_browser_batch: "by what it calls",
  control: "by what it calls",
};

export const COMPUTER_COMMAND_KINDS: Readonly<Record<string, ActionKind>> = {
  "snapshot": "computer-look",
  "find": "computer-look",
  "screenshot": "computer-look",
  "get": "computer-look",
  "is": "computer-look",
  "wait": "computer-look",
  "list-windows": "computer-look",
  "list-apps": "computer-look",
  "list-displays": "computer-look",
  "list-surfaces": "computer-look",
  "list-notifications": "computer-look",
  "clipboard-get": "computer-look",
  "status": "computer-look",
  "skills get": "computer-look",
  "type": "computer-move",
  "set-value": "computer-move",
  "clear": "computer-move",
  "focus": "computer-move",
  "expand": "computer-move",
  "collapse": "computer-move",
  "scroll": "computer-move",
  "scroll-to": "computer-move",
  "hover": "computer-move",
  "mouse-move": "computer-move",
  "mouse-wheel": "computer-move",
  "right-click": "computer-move",
  "launch": "computer-move",
  "focus-window": "computer-move",
  "resize-window": "computer-move",
  "move-window": "computer-move",
  "minimize": "computer-move",
  "maximize": "computer-move",
  "restore": "computer-move",
  "open-system-surface": "computer-move",
  "clipboard-set": "computer-move",
  "clipboard-clear": "computer-move",
  "dismiss-notification": "computer-move",
  "dismiss-all-notifications": "computer-move",
  "click": "computer-commit",
  "double-click": "computer-commit",
  "triple-click": "computer-commit",
  "mouse-click": "computer-commit",
  "press": "computer-commit",
  "drag": "computer-commit",
  "select": "computer-commit",
  "toggle": "computer-commit",
  "check": "computer-commit",
  "uncheck": "computer-commit",
  "close-app": "computer-commit",
  "notification-action": "computer-commit",
};

export const COMPUTER_TOOL_KINDS: Readonly<Record<string, ToolKind>> = {
  desktop_observe: "computer-look",
  desktop_act: "by what it calls",
  run_script: "by what it calls",
  control: "by what it calls",
};

type Args = Readonly<Record<string, unknown>>;

interface KindsByCall {
  does(args: Args): unknown;
  kinds: Readonly<Record<string, ActionKind>>;
}

const byAction = (kinds: KindsByCall["kinds"]): KindsByCall => ({ does: ({ action }) => action, kinds });

export const KINDS_BY_CALL: Readonly<Record<string, KindsByCall>> = {
  assignment_control: byAction({ read: "look", restart: "message-bot", cancel: "message-bot" }),
  app_settings: { does: ({ action = "list" }) => action, kinds: { list: "look", set: "small-change" } },
  manage_bot_skills: byAction({ list: "look", add: "own-work", enable: "own-work", disable: "own-work", remove: "own-work" }),
  chat_app_bots: byAction({ status: "look", connect: "connection", allow: "connection", remove_access: "connection", disconnect: "connection", send: "words" }),
  trigger: byAction({ create: "own-work", update: "own-work", resume: "own-work", run_now: "own-work", again: "own-work", pause: "small-change", note: "own-memory", fail: "app-note" }),
  memory_update: byAction({ write: "own-memory", forget: "delete-data" }),
  vault_contact: byAction({ save: "small-change", lookup: "look" }),
  background_job: byAction({ start: "start-work", list: "look", logs: "look", stop: "small-change" }),
  mcp_server: byAction({
    list: "look", test: "look", add: "access-setting", update: "access-setting", enable: "access-setting", disable: "small-change",
    remove: "access-setting", restart: "app-upkeep", sign_in: "connect-app", sign_out: "connection",
  }),
  select_computer: { does: ({ surface, computer }) => surface || computer ? "choose" : "list", kinds: { list: "look", choose: "use-computer" } },
  desktop_act: { does: ({ command }) => command, kinds: COMPUTER_COMMAND_KINDS },
};

const ENGINE_TOOL_KINDS: Readonly<Record<string, ActionKind>> = {
  Bash: "command",
  PowerShell: "command",
  shell: "command",
  permissions: "command",
  Write: "file-change",
  Edit: "file-change",
  MultiEdit: "file-change",
  NotebookEdit: "file-change",
  edit: "file-change",
  delete: "file-change",
  move: "file-change",
  Read: "look",
  Grep: "look",
  Glob: "look",
  read: "look",
  search: "look",
  think: "look",
  WebFetch: "look",
  WebSearch: "look",
  fetch: "look",
  web_search: "look",
  "web-search": "look",
  search_web: "look",
};

const RESERVED_SERVER_TOOLS: Readonly<Record<string, Readonly<Record<string, ToolKind>>>> = {
  agents: BOT_TOOL_KINDS, apps: APP_TOOL_KINDS, browser: BROWSER_TOOL_KINDS, computer: COMPUTER_TOOL_KINDS,
};

const kindIn = (kinds: Readonly<Record<string, ToolKind>>, name: string): ToolKind | undefined => Object.hasOwn(kinds, name) ? kinds[name] : undefined;

function kindOfCall(tool: string, args: Args): ToolKind {
  const byCall = Object.hasOwn(KINDS_BY_CALL, tool) ? KINDS_BY_CALL[tool] : undefined;
  if (!byCall) return "by what it calls";
  const does = String(byCall.does(args));
  return Object.hasOwn(byCall.kinds, does) ? byCall.kinds[does]! : "added-tool";
}

export function toolKind(name: string, args?: Args): ToolKind {
  const [, server = "", tool = ""] = /^mcp__([a-z]+)__(.+)$/.exec(name) ?? [];
  const known = server ? kindIn(RESERVED_SERVER_TOOLS[server] ?? {}, tool) : kindIn(ENGINE_TOOL_KINDS, name);
  if (known === "by what it calls" && args) return kindOfCall(tool, args);
  return known ?? (nameIsCommand(name) ? "command" : "added-tool");
}

const KIND_BY_EFFECT: Readonly<Record<AppEffect, ActionKind>> = { read: "look", write: "app-change", delete: "app-delete" };

export function appActionKind(call: AppCall): ActionKind {
  if (appMailOf(call)) return "message";
  if (buysWithApp(call)) return "buy";
  if (call.app.effect === "delete") return "app-delete";
  if (messageReviewOf([call])) return "message";
  if (sendsWithApp(call)) return "app-send";
  return call.app.raw ? "app-change" : KIND_BY_EFFECT[call.app.effect];
}

export const MESSAGE_KINDS: Readonly<Record<Exclude<WireMessage["kind"], "options">, ActionKind>> = {
  "text": "words",
  "activity": "app-note",
  "screen": "computer-look",
  "connector": "connect-app",
  "secret": "type-secret",
  "signin": "do-yourself",
  "routine.run": "start-work",
  "goal.run": "start-work",
  "digest": "app-note",
  "compaction": "app-note",
  "compacted": "app-note",
  "call": "call",
  "widget": "bot-card",
  "app": "bot-card",
  "ui": "bot-card",
  "design": "design",
  "own-voice": "bot-card",
};

export const EVENT_KINDS: Readonly<Record<WireEvent["kind"], ActionKind>> = {
  "wait": "app-note",
  "ai": "app-note",
  "batch": "app-note",
  "app": "access-setting",
  "routine": "app-note",
  "same-name": "app-note",
  "known-job": "app-note",
  "project": "small-change",
  "moved": "move-thread",
  "computer": "app-note",
  "answered-for-you": "message-bot",
};

type DetailOfACard =
  | "title" | "subtitle" | "options" | "requestType" | "answered" | "answeredText" | "dismissed" | "answeredBy" | "decider" | "requestId" | "tool"
  | "actionKind" | "held" | "expired" | "stopped" | "heldCode" | "script" | "allowSession" | "allowTask" | "allowedFor" | "deletedBot" | "autoApplied" | "undone"
  | "fixedOptions" | "send" | "waits" | "revision" | "emailProblem" | "sendResult" | keyof CardRuleField;

type CardKinds = { readonly [Field in Exclude<keyof OptionCardData, DetailOfACard>]-?: ActionKind | ((value: NonNullable<OptionCardData[Field]>) => ActionKind) };

export const CARD_KINDS: CardKinds = {
  purchase: "buy",
  email: "message",
  messageReview: "message",
  outboundRequest: ({ purchase }) => purchase ? "buy" : "app-send",
  scriptList: "script-list",
  computer: "use-computer",
  jobOffer: "job-offer",
  routineRequest: ({ suggested, operation }) => suggested ? "suggested-routine" : operation.action === "delete" ? "delete-data" : "own-work",
  webhookRequest: ({ operation }) => operation.action === "delete" ? "delete-data" : "own-work",
  skillRequest: "own-work",
  skillsChange: "own-work",
  profileRequest: "own-work",
  modelRequest: "small-change",
  settingsChange: "access-setting",
  mcpRequest: "access-setting",
  teamSetupRequest: ({ deletion }) => deletion ? "delete-bot" : "make-bot",
  teamMemoryRequest: "own-memory",
  exactCommand: "command",
  appAction: "app-change",
  questionRequest: "your-words",
  quotaSwitch: "your-words",
  waitRequest: "app-note",
};

export function cardKind(card: OptionCardData): ToolKind {
  if (card.actionKind) return card.actionKind;
  for (const field of Object.keys(CARD_KINDS) as (keyof CardKinds)[]) {
    const value = card[field], kind = CARD_KINDS[field] as ActionKind | ((value: unknown) => ActionKind);
    if (value !== undefined) return typeof kind === "function" ? kind(value) : kind;
  }
  return card.tool && card.requestType !== "question" ? toolKind(card.tool) : "your-words";
}
