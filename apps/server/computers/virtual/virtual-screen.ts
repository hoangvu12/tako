import type { IndependentScreenTarget } from "../../shared-desktop-screens.ts";

export const DESKTOP_PROGRAM = "/usr/local/libexec/duskbot/agent-desktop";

const FIRST_SCREEN = { display: 1, runtimeDir: "/run/user/1000", chromiumProfile: "/home/cua/.config/chromium", cdpPort: 9222 };

function placeOf(screen: IndependentScreenTarget | undefined): Record<string, string> {
  const { display, runtimeDir, chromiumProfile, cdpPort } = screen ?? FIRST_SCREEN;
  return {
    HOME: "/home/cua",
    DISPLAY: `:${display}`,
    XDG_SESSION_TYPE: "x11",
    XDG_RUNTIME_DIR: runtimeDir,
    DBUS_SESSION_BUS_ADDRESS: `unix:path=${runtimeDir}/bus`,
    DUSK_CHROMIUM_PROFILE: chromiumProfile,
    DUSK_CDP_PORT: String(cdpPort),
  };
}

/** omb-screen stops what carries these with the screen, so nothing a bot opened is left for the next bot on it. */
const ownedBy = (screen: IndependentScreenTarget): Record<string, string> => ({
  DUSK_SCREEN_MANAGED: "1",
  DUSK_SCREEN_DISPLAY: String(screen.display),
  DUSK_SCREEN_BOT_HASH: screen.botHash,
  DUSK_SCREEN_GENERATION: screen.generation,
});

const stateFolder = (screen: IndependentScreenTarget | undefined) => `/tmp/omb-agent-desktop/${screen?.display ?? FIRST_SCREEN.display}`;

/** agent-desktop 1.4.1 keeps one lock for actions per Linux user; as a sandbox guest it keeps it in XDG_RUNTIME_DIR, so
 * bots on two screens of one computer don't wait for each other. */
const agentDesktop = (screen: IndependentScreenTarget | undefined): Record<string, string> => ({
  AGENT_DESKTOP_HOME: stateFolder(screen),
  AGENT_DESKTOP_SANDBOX_GUEST: "1",
});

const exec = (container: string, env: Record<string, string>, command: string[], options: string[]) =>
  ["exec", ...options, "-u", "cua", ...Object.entries(env).flatMap(([name, value]) => ["-e", `${name}=${value}`]), container, ...command];

/** A command on one screen of a virtual computer, as its desktop user. */
export function onScreen(container: string, screen: IndependentScreenTarget | undefined, command: string[], options: string[] = []): string[] {
  return exec(container, placeOf(screen), command, options);
}

/** agent-desktop on one screen; what it starts ends with that screen. */
export function desktopProgramOn(container: string, screen: IndependentScreenTarget | undefined, options: string[] = []): string[] {
  return exec(container, { ...placeOf(screen), ...agentDesktop(screen), ...(screen ? ownedBy(screen) : {}) }, [DESKTOP_PROGRAM], options);
}

export function forgetSessionOn(container: string, screen: IndependentScreenTarget | undefined, session: string): string[] {
  return exec(container, {}, ["rm", "-rf", "--", `${stateFolder(screen)}/sessions/${session}`], []);
}

const PROBE = `timeout "$1" sh -c 'until [ -S /tmp/.X11-unix/X1 ] && [ -S "$XDG_RUNTIME_DIR/bus" ]; do sleep 0.05; done' || { echo "its screen did not start" >&2; exit 1; }
exec "$2" list-windows >&2`;

/** Waits up to `waitMs` for the first screen, then asks agent-desktop for its windows; fails with what was wrong. */
export function desktopProbeOn(container: string, waitMs = 0): string[] {
  const seconds = (Math.max(100, waitMs) / 1_000).toFixed(1);
  return exec(container, { ...placeOf(undefined), ...agentDesktop(undefined) }, ["sh", "-c", PROBE, "tako-probe", seconds, DESKTOP_PROGRAM], []);
}

const PICTURE = `import base64, io, sys
from PIL import ImageGrab
image = ImageGrab.grab(xdisplay="")
image.thumbnail((1280, 1280))
output = io.BytesIO()
image.convert("RGB").save(output, format="JPEG", quality=70)
sys.stdout.write(base64.b64encode(output.getvalue()).decode("ascii"))`;

/** A small picture of one screen, as base64 JPEG on stdout. */
export function desktopPictureOn(container: string, screen: IndependentScreenTarget | undefined): string[] {
  return onScreen(container, screen, ["/usr/bin/python3", "-I", "-c", PICTURE]);
}
