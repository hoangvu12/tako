// The real-Chrome suites run when DUSK_CDP_CHROME names a Chrome, or
// when DUSK_CDP_E2E=1 asks for the one installed in the usual place (GitHub's
// runners have Google Chrome). Otherwise they are skipped.
import { existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";

const INSTALLED: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
  linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/opt/google/chrome/chrome"],
  win32: [
    `${process.env["PROGRAMFILES"] ?? "C:\\Program Files"}\\Google\\Chrome\\Application\\chrome.exe`,
    `${process.env["PROGRAMFILES(X86)"] ?? "C:\\Program Files (x86)"}\\Google\\Chrome\\Application\\chrome.exe`,
    `${process.env["LOCALAPPDATA"] ?? ""}\\Google\\Chrome\\Application\\chrome.exe`,
  ],
};

function chromeForTests(): string | null {
  const named = process.env.DUSK_CDP_CHROME;
  if (named) {
    if (!existsSync(named)) throw new Error(`DUSK_CDP_CHROME names no file: ${named}`);
    return named;
  }
  if (process.env.DUSK_CDP_E2E !== "1") return null;
  const found = (INSTALLED[process.platform] ?? []).find((path) => existsSync(path));
  if (!found) throw new Error("DUSK_CDP_E2E=1 but no installed Google Chrome was found; set DUSK_CDP_CHROME.");
  return found;
}

export const CHROME = chromeForTests();
if (!CHROME) console.log("skipping the real-Chrome suites: set DUSK_CDP_CHROME to a Chrome executable, or DUSK_CDP_E2E=1 to use the installed Google Chrome");

export function testRoot(): string {
  const root = process.env.DUSK_CDP_TEST_TMP ?? tmpdir();
  mkdirSync(root, { recursive: true });
  return root;
}
