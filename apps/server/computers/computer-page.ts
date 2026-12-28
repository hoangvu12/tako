import type { WireDevice } from "../../../packages/shared/device-link.ts";

export type ComputerPromptKind = "vps" | "local";
type DeviceInUse = Pick<WireDevice, "name" | "platform" | "self">;
const GONE: DeviceInUse = { name: "that computer", self: false };

const SYSTEMS: Partial<Record<string, string>> = { win32: "Windows", darwin: "macOS", linux: "Linux" };
export const systemName = (platform: string | undefined) => platform && (SYSTEMS[platform] ?? platform);

const VPS =
  " You have your own Linux desktop: a sandboxed computer on the person's own VPS, with Chromium, a terminal and a file manager. /home/cua is its own persistent volume: files and Chromium profiles there survive when the desktop is made anew, system changes outside it don't. Save work under /home/cua/workspace. Put throwaway files (your own screenshots, temporary downloads, scratch output) in /home/cua/scratch: it is emptied when each turn ends, so never keep a file the person asked for there. vm_exec runs a shell command on this desktop and returns its output: use it for downloads (curl), APIs, page data, files and CSVs (python3), never a terminal window, and use the screen for what needs a real browser or app. Your own shell tool runs on the server, not on this desktop, and cannot see its files. To give the person a file you made there, call attach_file with its /home/cua path; the chat keeps its own copy, so attach a screenshot before the turn ends rather than linking it.";

const theirs = ({ name, platform, self }: DeviceInUse) =>
  ` You work on ${name}, one of the person's own computers${platform ? ` (${systemName(platform)})` : ""}, with their apps, files and sign-ins; they may be using it right now. Tako asks them itself before your first action there, so don't ask in chat; after a no, finish another way. Their yes covers everything you do there, headed: true included. Still stay in the background wherever that works, and use headed: true only for a step that fails without it. The message box of most chat apps is one of those: text typed there without it reports success, but the app doesn't notice it. Commands and files there need no screen: ${self ? "your own shell tool runs on it" : `run_command with device ${JSON.stringify(name)}`}. attach_file sends the person a file you saved there.`;

const HOW_TO_WORK =
  " Read the guide of desktop_observe once in a conversation before you start. Take single calls while you still find out what is on the screen; steps you already know, the same steps for many rows or files, and waiting for something go in one run_script. An OK only says that the action was sent: one app answered OK to Save five times and no file was there. Look at the result itself (the file, the value, the sent message) before you say it is done.";

const HOW_TO_WORK_WITH_CONTROL =
  " Work its programs with the control tool: window is the title of the program's window or the program's name, and steps the whole list of steps you can foresee, over several windows of that program too. Give single steps only while you still find out what is on the screen. desktop_observe and desktop_act are for what control has no step for, such as a right click, dragging, the clipboard or a window's size. \"done\" says that the window changed: look at the result itself (the file, the value, the sent message) before you say it is done.";

export function computerPage(kind: ComputerPromptKind, device: DeviceInUse = GONE, hasControl = false): string {
  return (kind === "local" ? theirs(device) : VPS) + (hasControl ? HOW_TO_WORK_WITH_CONTROL : HOW_TO_WORK);
}
