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
  const named = process.env.TAKO_CDP_CHROME;
  if (named) {
    if (!existsSync(named)) throw new Error(`TAKO_CDP_CHROME names no file: ${named}`);
    return named;
  }
  if (process.env.TAKO_CDP_E2E !== "1") return null;
  const found = (INSTALLED[process.platform] ?? []).find((path) => existsSync(path));
  if (!found) throw new Error("TAKO_CDP_E2E=1 but no installed Google Chrome was found; set TAKO_CDP_CHROME.");
  return found;
}

export const CHROME = chromeForTests();
if (!CHROME) console.log("skipping the real-Chrome suites: set TAKO_CDP_CHROME to a Chrome executable, or TAKO_CDP_E2E=1 to use the installed Google Chrome");

export function testRoot(): string {
  const root = process.env.TAKO_CDP_TEST_TMP ?? tmpdir();
  mkdirSync(root, { recursive: true });
  return root;
}
