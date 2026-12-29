import { appToolWords } from "@/lib/app-tools";
import { controlWork, isControlTool, type ControlWork, type Input } from "@/lib/computer-step";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { Message } from "@/state/store";
import { checksPageOnly } from "../../../../packages/shared/app";

type StepTool = Pick<NonNullable<Message["tool"]>, "name" | "summary" | "whose" | "label" | "input">;

const STEP_KEYS: Record<string, LocaleKey> = {
  bash: "toolStep.runCommand",
  shell: "toolStep.runCommand",
  terminal: "toolStep.runCommand",
  run_command: "toolStep.runCommand",
  execute: "toolStep.runCommand",
  computer_exec: "toolStep.runCommand",
  read: "toolStep.readFile",
  read_file: "toolStep.readFile",
  view: "toolStep.readFile",
  write: "toolStep.writeFile",
  create_file: "toolStep.writeFile",
  edit: "toolStep.editFile",
  multiedit: "toolStep.editFile",
  str_replace: "toolStep.editFile",
  apply_patch: "toolStep.editFile",
  notebookedit: "toolStep.editFile",
  delete: "toolStep.deleteFile",
  grep: "toolStep.searchFiles",
  glob: "toolStep.searchFiles",
  find: "toolStep.searchFiles",
  search: "toolStep.searchFiles",
  ls: "toolStep.searchFiles",
  websearch: "toolStep.searchWeb",
  web_search: "toolStep.searchWeb",
  webfetch: "toolStep.openWebPage",
  web_fetch: "toolStep.openWebPage",
  fetch: "toolStep.openWebPage",
  open_url: "toolStep.openWebPage",
  screenshot: "toolStep.lookAtScreen",
  computer_screenshot: "toolStep.lookAtScreen",
  click: "toolStep.useComputer",
  type_text: "toolStep.useComputer",
  press_key: "toolStep.useComputer",
  scroll: "toolStep.useComputer",
  computer_batch: "toolStep.useComputer",
  desktop_observe: "toolStep.lookAtScreen",
  desktop_act: "toolStep.useComputer",
  run_script: "toolStep.runScript",
  run_tako_script: "toolStep.runScript",
  todowrite: "toolStep.updatePlan",
  update_plan: "toolStep.updatePlan",
  schedule: "toolStep.waitForBackgroundTask",
  manage_task: "toolStep.checkBackgroundTask",
  command_status: "toolStep.checkBackgroundTask",
  send_command_input: "toolStep.runCommand",
  read_terminal: "toolStep.runCommand",
  view_file: "toolStep.readFile",
  list_dir: "toolStep.searchFiles",
  grep_search: "toolStep.searchFiles",
  find_by_name: "toolStep.searchFiles",
  write_to_file: "toolStep.writeFile",
  replace_file_content: "toolStep.editFile",
  multi_replace_file_content: "toolStep.editFile",
  search_web: "toolStep.searchWeb",
  read_url_content: "toolStep.openWebPage",
  browser_subagent: "toolStep.useBrowser",
  invoke_subagent: "toolStep.askHelper",
  manage_subagents: "toolStep.askHelper",
  task: "toolStep.askHelper",
  agent: "toolStep.askHelper",
  think: "toolStep.think",
  list_bots: "toolStep.checkTeam",
  web_search_many: "toolStep.searchWeb",
  vm_exec: "toolStep.runCommand",
  x_search: "toolStep.searchX",
  coordinate_bots: "toolStep.askTeammate",
  session_search: "toolStep.searchPastChats",
  memory_update: "toolStep.updateMemory",
  recall_memory: "toolStep.recallMemory",
  tell_me_about: "toolStep.tellMeAbout",
  keep_track: "toolStep.keepTrack",
  commitment: "toolStep.keepTrack",
  attach_file: "toolStep.attachFile",
  select_computer: "toolStep.pickComputer",
  trigger: "toolStep.manageAutomations",
  trigger_info: "toolStep.checkAutomations",
  tool: "toolStep.useTool",
  other: "toolStep.useTool",
  mcp: "toolStep.useTool",
};

const CONTROL_KEYS: Record<ControlWork, LocaleKey> = { job: "toolStep.useKnownJob", learn: "toolStep.learnJob", website: "toolStep.useBrowser", program: "toolStep.useComputer" };

export function fieldsOf(input: string | undefined): Input {
  try {
    return JSON.parse(input ?? "") as Input;
  } catch {
    return null;
  }
}

function sentence(words: string): string {
  const flat = words.replace(/\s+/g, " ").trim();
  return flat.charAt(0).toUpperCase() + flat.slice(1);
}

export function withWhose(label: string, tool: Pick<StepTool, "whose">): string {
  return tool.whose ? `${label} · ${t("toolStep.usingWhose", { person: tool.whose.person, app: tool.whose.app })}` : label;
}

export function toolStepLabel(tool: StepTool): string {
  return withWhose(stepWords(tool), tool);
}

function stepWords(tool: StepTool): string {
  const { name } = tool;
  if (tool.label) return tool.label;
  // Codex and ACP title a command's chip with the command line, and only a command carries a summary
  if (tool.summary) return t("toolStep.runCommand");
  // Antigravity titles a call that has no summary "Run <tool id>"
  const ran = /^Run ([a-z][a-z0-9_]*)$/.exec(name)?.[1];
  const id = ran && (ran.includes("_") || STEP_KEYS[ran] || isControlTool(ran)) ? ran : name;
  // Claude names a call mcp__agents__tool; the chat runtime names it agents_tool.
  const bare = id.replace(/^mcp__.+?__(?=.)/, "").replace(/^agents_(?=.)/, "");
  if (bare.toLowerCase() === "vault_contact") return t(fieldsOf(tool.input)?.action === "save" ? "toolStep.saveContact" : "toolStep.lookUpContact");
  if (bare.toLowerCase() === "show_html") return t(checksPageOnly(tool.input) ? "toolStep.checkPage" : "toolStep.showPage");
  if (isControlTool(bare.toLowerCase())) return t(CONTROL_KEYS[controlWork(fieldsOf(tool.input))]);
  const inApp = appToolWords(id, tool.input);
  if (inApp) return inApp;
  const key = STEP_KEYS[bare.toLowerCase()];
  if (key) return t(key);
  if (/\s/.test(id)) return id;
  if (/(?:^|_)browser_/i.test(bare)) return t("toolStep.useBrowser");
  const words = bare
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.:]+/g, " ")
    .toLowerCase();
  return sentence(words) || t("toolStep.useTool");
}
