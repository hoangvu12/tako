export const DESKTOP_COMMANDS_WANTED: "tako:desktop-commands-wanted";
export const DESKTOP_COMMANDS_OFFER: "tako:desktop-commands";
export const DESKTOP_COMMAND: "tako:desktop-command";
export const DESKTOP_COMMAND_RESULT: "tako:desktop-command-result";
export const COMPUTER_USE_STOPPED: "tako:computer-use-stopped";

interface Port { postMessage(message: object): void }

export function createDesktopCommands(deps: { isCurrent: (proc: Port) => boolean }): {
  add(name: string, run: (input: Record<string, unknown>) => unknown): void;
  receive(proc: Port, message: unknown): boolean;
};
