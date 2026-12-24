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

/** agent-desktop 1.4.1 keeps one lock for actions per Linux user; as a sandbox guest it keeps it in XDG_RUNTIME_DIR, so
 * bots on two screens of one computer don't wait for each other. */
const agentDesktop = (screen: IndependentScreenTarget | undefined): Record<string, string> => ({
  AGENT_DESKTOP_HOME: `/tmp/omb-agent-desktop/${screen?.display ?? FIRST_SCREEN.display}`,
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
