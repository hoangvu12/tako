interface DesktopMessage { data?: object }
export interface DesktopPort {
  on(event: "message", listener: (event: DesktopMessage) => void): void;
  postMessage(message: object): void;
}

/** Only Electron's utility process supplies parentPort, private to the desktop main process; plain Node leaves it absent.
 * It delivers the messages waiting on it once, to whoever listens by then. */
export const desktopPort = (process as NodeJS.Process & { parentPort?: DesktopPort }).parentPort;

let whileLoading: DesktopMessage[] | null = [];
desktopPort?.on("message", (event) => { whileLoading?.push(event); });

export function receiveDesktopMessages(receive: (event: DesktopMessage) => void): void {
  const early = whileLoading ?? [];
  whileLoading = null;
  desktopPort?.on("message", receive);
  setImmediate(() => { for (const event of early) receive(event); });
}
