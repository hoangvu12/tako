import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { CdpConnection, type CdpSession } from "../cdp/connection.ts";
import { openGate } from "../egress/gate.ts";
import { sandboxDisabled } from "./host-setup.ts";
import { needsNoSandbox } from "./identity.ts";
import { FIRST_START_MS, launchChrome } from "./launch.ts";
import { hasSnapChromium, type ChromeHost } from "./resolve.ts";

const LOADING_MS = 60_000, PRINTING_MS = 10 * 60_000;
const PART_BYTES = 1024 * 1024;
const WAITING_MS = 250;
const NOWHERE = "This browser only prints our own files.";

export function noBrowser(host: ChromeHost): string {
  const snap = hasSnapChromium(host) ? " The Chromium there is a Snap, which can't open Tako's files." : "";
  return `A PDF is printed with a browser, and the computer this bot runs on has none that Tako can use.${snap} Install Google Chrome there, then export again.`;
}

export async function openPage(browser: CdpConnection, url: string, timeoutMs: number): Promise<CdpSession> {
  const { targetId } = await browser.root.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.root.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
  const page = browser.session(sessionId)!;
  await page.send("Page.enable");
  await Promise.all([page.waitFor("Page.loadEventFired", { timeoutMs }), page.send("Page.navigate", { url })]);
  return page;
}

async function pdfOf(browser: CdpConnection, url: string): Promise<Buffer> {
  const page = await openPage(browser, url, LOADING_MS);
  await page.send("Runtime.evaluate", { expression: "document.fonts.ready.then(() => true)", awaitPromise: true }, { pageWorld: true, timeoutMs: LOADING_MS });
  const { stream } = await page.send<{ stream: string }>("Page.printToPDF", { preferCSSPageSize: true, transferMode: "ReturnAsStream" }, { timeoutMs: PRINTING_MS });
  const parts: Buffer[] = [];
  for (;;) {
    const { data, eof } = await page.send<{ data: string; eof: boolean }>("IO.read", { handle: stream, size: PART_BYTES });
    parts.push(Buffer.from(data, "base64"));
    if (eof) return Buffer.concat(parts);
  }
}

async function* withChancesToLeave<Result, Progress>(work: Promise<Result>, progress: Progress): AsyncGenerator<Progress, Result> {
  const finished = work.then((result) => ({ result }));
  finished.catch(() => undefined);
  for (;;) {
    const done = await Promise.race([finished, delay(WAITING_MS)]);
    if (done) return done.result;
    yield progress;
  }
}

export async function* printed<Progress>(executablePath: string, page: string, folder: string, progress: Progress): AsyncGenerator<Progress, Buffer> {
  const gate = await openGate({ refuseName: () => NOWHERE, decide: async () => NOWHERE });
  const launching = launchChrome({
    executablePath, userDataDir: join(folder, "browser"), forPaper: true, host: existsSync("/.dockerenv") ? "container" : "desktop",
    sandbox: !needsNoSandbox() && !sandboxDisabled(process.env), egressPort: gate.port, handshakeTimeoutMs: FIRST_START_MS,
  }).catch((error: Error) => { throw new Error(`The browser that prints a PDF didn't start. ${error.message}`); });
  try {
    const { transport } = yield* withChancesToLeave(launching, progress);
    return yield* withChancesToLeave(pdfOf(new CdpConnection(transport), pathToFileURL(page).href), progress);
  } finally {
    await launching.then((browser) => browser.close(0), () => undefined);
    await gate.close();
  }
}
