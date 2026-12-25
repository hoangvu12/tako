import { basename, dirname, join } from "node:path";

/**
 * @param {{ packaged: boolean, logs: string, env?: Record<string, string | undefined>, userDataDir?: string | null, home?: string }} input
 *   logs: the app's logs folder; userDataDir: the run's --user-data-dir, if any; home: this user's real home folder
 * @returns {string}
 */
export function desktopLogDir({ packaged, logs, env = process.env, userDataDir = null, home = "" }) {
  if (packaged) return logs;
  if (env.TAKO_LOG_DIR) return env.TAKO_LOG_DIR;
  if (env.TAKO_DATA_DIR) return join(env.TAKO_DATA_DIR, "logs");
  if (userDataDir) return join(userDataDir, "logs");
  // a run under a home of its own (a test's temp HOME): that home's
  if (env.HOME && home && env.HOME !== home) return join(env.HOME, ".tako", "logs");
  // the person's own dev app: beside the installed app's folder, never in it
  return join(dirname(logs), `${basename(logs)}-dev`);
}
