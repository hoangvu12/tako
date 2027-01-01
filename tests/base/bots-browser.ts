import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { browserInstallCommand } from "./server-command.ts";

export const INSTALLED_CHROME = "/opt/google/chrome/chrome";
const KEPT_FOR_THE_NEXT_TEST = join(tmpdir(), "tako-bots-browser");

export async function startsChromeOnce(): Promise<void> {
  const profile = await mkdtemp(join(tmpdir(), "tako-chrome-once-"));
  await promisify(execFile)(INSTALLED_CHROME, ["--headless=new", "--no-sandbox", "--no-first-run", "--use-mock-keychain", "--password-store=basic", `--user-data-dir=${profile}`, "--dump-dom", "about:blank"]);
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}

export async function botsBrowser(): Promise<Record<string, string>> {
  const [program, ...words] = browserInstallCommand();
  const { stdout } = await promisify(execFile)(program!, words, { env: { ...process.env, TAKO_DATA_DIR: KEPT_FOR_THE_NEXT_TEST } });
  const [installed] = /\/\S+agent-browser$/m.exec(stdout) ?? [];
  if (!installed) throw new Error(`the bots' browser was not installed: ${stdout}`);
  return { TAKO_AGENT_BROWSER_PATH: installed, TAKO_CHROME_PATH: INSTALLED_CHROME };
}
