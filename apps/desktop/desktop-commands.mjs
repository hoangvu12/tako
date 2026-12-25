export const DESKTOP_COMMANDS_WANTED = "tako:desktop-commands-wanted";
export const DESKTOP_COMMANDS_OFFER = "tako:desktop-commands";
export const DESKTOP_COMMAND = "tako:desktop-command";
export const DESKTOP_COMMAND_RESULT = "tako:desktop-command-result";
export const COMPUTER_USE_STOPPED = "tako:computer-use-stopped";

export function createDesktopCommands({ isCurrent }) {
  const commands = new Map();
  return {
    add(name, run) { commands.set(name, run); },
    receive(proc, message) {
      if (message?.type !== DESKTOP_COMMANDS_WANTED && message?.type !== DESKTOP_COMMAND) return false;
      if (!isCurrent(proc)) return true;
      if (message.type === DESKTOP_COMMANDS_WANTED) {
        proc.postMessage({ type: DESKTOP_COMMANDS_OFFER, commands: [...commands.keys()] });
        return true;
      }
      const run = commands.get(message.command);
      void Promise.resolve()
        .then(() => {
          if (!run) throw new Error(`This app has no setting called ${message.command}.`);
          return run(message.input && typeof message.input === "object" ? message.input : {});
        })
        .then((state) => ({ ok: true, state: state ?? null }), (error) => ({ ok: false, error: error?.message ?? String(error) }))
        .then((result) => { try { proc.postMessage({ type: DESKTOP_COMMAND_RESULT, requestId: message.requestId, ...result }); } catch {} });
      return true;
    },
  };
}
