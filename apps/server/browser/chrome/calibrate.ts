import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CdpConnection, type CdpSession } from "../cdp/connection.ts";
import { DriverError } from "../cdp/errors.ts";
import type { HostKind } from "./flags.ts";
import { headedIdentity, HIGH_ENTROPY_HINTS, isChromeIdentity, type ChromeIdentity } from "./identity.ts";
import { FIRST_START_MS, launchChrome } from "./launch.ts";

/** userAgentData exists only in a secure context, such as a loopback page. */
const IDENTITY_PROBE = `(async () => ({
  userAgent: navigator.userAgent,
  hints: await navigator.userAgentData.getHighEntropyValues(${JSON.stringify(HIGH_ENTROPY_HINTS)}),
}))()`;

export interface CalibratedIdentity extends ChromeIdentity {
  /** Browser.getVersion's product, e.g. "Chrome/153.0.8010.12". */
  product: string;
  /** The binary's fingerprint when it was read. */
  fingerprint: string;
  calibratedAt: string;
}

/** Changes when the browser is updated in place: Chrome's updater rewrites the bundle's Info.plist on macOS, the
 * executable elsewhere. */
export function chromeFingerprint(path: string): string {
  const real = realpathSync(path);
  const plist = /\.app[\\/]Contents[\\/]MacOS[\\/][^\\/]+$/u.test(real) ? join(real, "..", "..", "Info.plist") : null;
  const stat = statSync(plist && existsSync(plist) ? plist : real);
  return createHash("sha256").update(`${real}\0${stat.size}\0${stat.mtimeMs}`).digest("hex").slice(0, 24);
}

const identityFolder = (dataDir: string) => join(dataDir, "browser", "identity");

export function identityFile(dataDir: string, executablePath: string): string {
  return join(identityFolder(dataDir), `${chromeFingerprint(executablePath)}.json`);
}

/** A blank page on an ephemeral loopback port: loopback is a secure context, where navigator.userAgentData exists. */
async function loopbackPage(): Promise<{ url: string; close: () => void }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    response.end("<!doctype html><title>calibration</title>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}

/**
 * Chrome on Windows now and then loses the first network navigation of a tab on a profile that never navigated. Chrome
 * for Testing 155 cancels it, net::ERR_ABORTED a moment after the request starts with nothing else navigating: on
 * GitHub's Windows runner 35 of 150 fresh starts, none of 90 second starts, none on macOS, and a data: page first did not
 * prevent it. The runner's Google Chrome 156 sometimes never answers Page.navigate instead, and the tab stays on
 * about:blank; that tab's next navigation went through. A second request went through every time, so a page of our own,
 * which has no side effects, is opened once more.
 */
export async function openOwnPage(tab: CdpSession, url: string, timeoutMs: number): Promise<void> {
  const committed = tab.waitFor("Page.frameNavigated", { match: ({ frame }) => (frame as { url?: string }).url === url, timeoutMs: 3 * timeoutMs });
  committed.catch(() => undefined);
  try {
    await navigate(tab, url, timeoutMs);
  } catch (error) {
    if (!lostFirstNavigation(error)) throw error;
    await navigate(tab, url, timeoutMs);
  }
  await committed;
}

async function navigate(tab: CdpSession, url: string, timeoutMs: number): Promise<void> {
  const { errorText } = await tab.send<{ errorText?: string }>("Page.navigate", { url }, { timeoutMs });
  if (errorText) throw new DriverError("navigation", `Opening ${url} failed: ${errorText}`, { errorText });
}

function lostFirstNavigation(error: unknown): boolean {
  return error instanceof DriverError && (error.detail?.errorText === "net::ERR_ABORTED" || error.detail?.unanswered === true);
}

async function newTab(browser: CdpConnection): Promise<CdpSession> {
  const { targetId } = await browser.root.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.root.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
  const tab = browser.session(sessionId)!;
  await tab.send("Page.enable");
  return tab;
}

const NAVIGATION_MS = 15_000;

export interface CalibrateOptions {
  executablePath: string;
  host: HostKind;
  /** The browser's environment; its HOME is always the account's real one. */
  env?: NodeJS.ProcessEnv;
  /** Where the throwaway profile goes. */
  tmpRoot?: string;
  sandbox?: boolean;
  handshakeTimeoutMs?: number;
}

/**
 * Reads what this binary reports about itself, headless, with no override and
 * no gate: the user agent with "HeadlessChrome" made "Chrome" (what it sends
 * headed) and its own client-hint metadata. A build
 * that names itself headless anywhere else, such as the headless shell, is refused.
 */
export async function calibrateIdentity(options: CalibrateOptions): Promise<CalibratedIdentity> {
  const fingerprint = chromeFingerprint(options.executablePath);
  const userDataDir = mkdtempSync(join(options.tmpRoot ?? tmpdir(), "dusk-calibrate-"));
  const page = await loopbackPage();
  const chrome = await launchChrome({
    executablePath: options.executablePath,
    userDataDir,
    host: options.host,
    ...(options.env ? { env: options.env } : {}),
    ...(options.sandbox === undefined ? {} : { sandbox: options.sandbox }),
    handshakeTimeoutMs: options.handshakeTimeoutMs ?? FIRST_START_MS,
  }).catch((error: unknown) => {
    page.close();
    rmSync(userDataDir, { recursive: true, force: true });
    throw error;
  });
  try {
    const browser = new CdpConnection(chrome.transport, { firstId: 1 });
    const tab = await newTab(browser);
    await openOwnPage(tab, page.url, NAVIGATION_MS);
    const { result } = await tab.send<{ result: { value?: { userAgent: unknown; hints: Record<string, unknown> } } }>("Runtime.evaluate", { expression: IDENTITY_PROBE, awaitPromise: true, returnByValue: true }, { pageWorld: true });
    if (!result.value) throw new Error("the browser did not say what it is");
    const identity = headedIdentity(result.value);
    await browser.root.send("Browser.close", {}, { timeoutMs: 5_000 }).catch(() => undefined);
    return { ...identity, product: chrome.version.product.replace("HeadlessChrome/", "Chrome/"), fingerprint, calibratedAt: new Date().toISOString() };
  } finally {
    await chrome.close(3_000);
    page.close();
    rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

function readCalibration(file: string, fingerprint: string): CalibratedIdentity | null {
  try {
    const stored = JSON.parse(readFileSync(file, "utf8")) as CalibratedIdentity;
    const usable = stored.fingerprint === fingerprint && typeof stored.product === "string"
      && isChromeIdentity({ userAgent: stored.userAgent, userAgentMetadata: stored.userAgentMetadata });
    return usable ? stored : null;
  } catch {
    return null;
  }
}

/** Calibrates once per binary and version, about a second, and keeps the result in `browser/identity/`. */
export async function loadOrCalibrateIdentity(
  dataDir: string,
  options: CalibrateOptions,
  calibrate: (options: CalibrateOptions) => Promise<CalibratedIdentity> = calibrateIdentity,
): Promise<{ identity: CalibratedIdentity; file: string; calibrated: boolean }> {
  const fingerprint = chromeFingerprint(options.executablePath);
  const file = identityFile(dataDir, options.executablePath);
  const stored = readCalibration(file, fingerprint);
  if (stored) return { identity: stored, file, calibrated: false };
  const identity = { ...await calibrate(options), fingerprint };
  mkdirSync(identityFolder(dataDir), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(identity, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, file);
  return { identity, file, calibrated: true };
}
