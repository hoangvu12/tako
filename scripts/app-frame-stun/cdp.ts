// A headless Chromium driven over the DevTools protocol for the attack suite. It never opens the person's own browser: CHROMIUM_PATH, or Chrome for Testing from the
// Playwright cache, with a throwaway profile.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { connect, type Cdp } from "../testing/chat-gallery/cdp.ts";

export interface CdpEvent { method: string; params: Record<string, unknown>; sessionId?: string }

function findChromium(): string {
  const fromEnv = process.env.CHROMIUM_PATH;
  if (fromEnv) return fromEnv;
  const cache = join(homedir(), "Library", "Caches", "ms-playwright");
  const linuxCache = join(homedir(), ".cache", "ms-playwright");
  for (const root of [cache, linuxCache]) {
    if (!existsSync(root)) continue;
    for (const dir of readdirSync(root).filter((name) => /^chromium-\d+$/.test(name)).sort().reverse()) {
      for (const candidate of [
        join(root, dir, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
        join(root, dir, "chrome-mac", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
        join(root, dir, "chrome-linux64", "chrome"),
        join(root, dir, "chrome-linux", "chrome"),
      ]) if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error("No Chromium found: set CHROMIUM_PATH, or run `npx playwright install chromium`.");
}

export class Browser {
  readonly events: CdpEvent[] = [];
  private cdp!: Cdp;
  private child!: ChildProcess;
  private profile = "";

  static async launch(): Promise<Browser> {
    const browser = new Browser();
    browser.profile = mkdtempSync(join(tmpdir(), "tako-artifacts-e2e-"));
    browser.child = spawn(findChromium(), [
      "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${browser.profile}`, "--no-first-run",
      "--no-default-browser-check", "--use-mock-keychain", "--password-store=basic", "--disable-background-networking",
      "--disable-component-update", "--disable-sync", "--metrics-recording-only", "about:blank",
    ], { stdio: ["ignore", "ignore", "pipe"] });
    const url = await new Promise<string>((resolve, reject) => {
      let text = "";
      const timer = setTimeout(() => reject(new Error(`Chromium did not start: ${text.slice(-500)}`)), 20_000);
      browser.child.stderr!.on("data", (chunk: Buffer) => {
        text += chunk.toString();
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(text);
        if (match) { clearTimeout(timer); resolve(match[1]!); }
      });
      browser.child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`Chromium exited ${code}: ${text.slice(-500)}`)); });
    });
    browser.cdp = await connect(url);
    browser.on((event) => { browser.events.push(event); });
    return browser;
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    return this.cdp.request(method, params, sessionId);
  }

  on(listener: (event: CdpEvent) => void): void {
    this.cdp.on((method, params, sessionId) => listener({ method, params, sessionId }));
  }

  async newPage(): Promise<Page> {
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank" }) as { targetId: string };
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true }) as { sessionId: string };
    const page = new Page(this, sessionId, targetId);
    await page.instrument(sessionId);
    return page;
  }

  async close(): Promise<void> {
    try { await this.send("Browser.close"); } catch { /* already gone */ }
    const exited = this.child.exitCode !== null || this.child.signalCode !== null
      ? Promise.resolve()
      : new Promise<void>((resolve) => this.child.once("exit", () => resolve()));
    this.child.kill("SIGKILL");
    await exited;
    rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

export class Page {
  readonly sessions = new Set<string>();
  readonly browser: Browser;
  readonly sessionId: string;
  readonly targetId: string;

  constructor(browser: Browser, sessionId: string, targetId: string) {
    this.browser = browser;
    this.sessionId = sessionId;
    this.targetId = targetId;
  }

  async instrument(sessionId: string): Promise<void> {
    this.sessions.add(sessionId);
    const send = (method: string, params: Record<string, unknown> = {}) => this.browser.send(method, params, sessionId);
    await Promise.all([send("Runtime.enable"), send("Network.enable"), send("Log.enable"), send("Page.enable").catch(() => {})]);
    await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    await send("Runtime.runIfWaitingForDebugger").catch(() => {});
  }

  watchChildren(): void {
    this.browser.on((event: CdpEvent) => {
      if (event.method !== "Target.attachedToTarget" || !event.sessionId || !this.sessions.has(event.sessionId)) return;
      const child = event.params.sessionId as string;
      void this.instrument(child);
    });
  }

  navigate(url: string): Promise<Record<string, unknown>> {
    return this.browser.send("Page.navigate", { url }, this.sessionId);
  }

  consoleLines(): string[] {
    const lines: string[] = [];
    for (const event of this.browser.events) {
      if (!event.sessionId || !this.sessions.has(event.sessionId)) continue;
      if (event.method === "Runtime.consoleAPICalled") {
        lines.push((event.params.args as Array<{ value?: unknown; description?: string }>).map((arg) => String(arg.value ?? arg.description ?? "")).join(" "));
      } else if (event.method === "Log.entryAdded") {
        lines.push(String((event.params.entry as { text: string }).text));
      } else if (event.method === "Runtime.exceptionThrown") {
        const details = event.params.exceptionDetails as { text: string; exception?: { description?: string } };
        lines.push(`${details.text} ${details.exception?.description ?? ""}`);
      }
    }
    return lines;
  }

}
