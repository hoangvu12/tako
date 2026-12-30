// The names the desktop proxy (`/api/desktop-viewer/<target>`) serves: one rule for the server and the renderer.

/** A bot's VPS desktop is `vps/<botId>`. */
export const DESKTOP_VIEWER_TARGET = /^vps\/[\w-]+$/;

const SCREEN_SOCKET = /^\/api\/desktop-viewer\/vps\/[\w-]+\/websockify$/;

/** The socket that carries a bot's live screen. The phone app's page may open it with its session in the address. */
export const isScreenSocket = (path: string): boolean => SCREEN_SOCKET.test(path);
