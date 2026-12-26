// What `pnpm dev:app` uses when nothing says otherwise, so it runs beside the installed app instead of sharing its
// single-instance lock, its port 8799 and its data folder. TAKO_PORT, TAKO_DATA_DIR and --user-data-dir always win.
import { basename, dirname, join } from "node:path";

export const DEV_FIRST_PORT = 8819;
const SEARCH_SPAN = 100;

export function devUserDataDir(userData) {
  return basename(userData).endsWith("-dev") ? userData : join(dirname(userData), `${basename(userData)}-dev`);
}

export function devDataDir(env, home) {
  return env.TAKO_DATA_DIR || join(home, ".tako-dev");
}

export async function devPort(env, taken) {
  if (/^\d{2,5}$/.test(env.TAKO_PORT ?? "")) return Number(env.TAKO_PORT);
  if (!(await taken(8799))) return 8799;
  for (let port = DEV_FIRST_PORT; port < DEV_FIRST_PORT + SEARCH_SPAN; port += 1) {
    if (!(await taken(port)) && !(await taken(port + 1))) return port;
  }
  throw new Error(`no free port from ${DEV_FIRST_PORT}; set TAKO_PORT`);
}
